<#
  供应商情报巡检 v2 —— 快照 + 变动提醒
  数据源：
    1) 公开端点 API（免 Key）：该模型下全部供应商端点的价格/精度/容量/在线率
    2) 公开模型列表（免 Key）：deepseek/* 模型族的版本时间线
    3) 预设接口（需 Key）：你在用的 OpenRouter 预设路由（only/order/allow_fallbacks）
  产出：
    快照.md      每次都刷新，作为决策依据的现状快照
    变动记录.md  只在真有变化时追加
  token 消耗：0（不调用任何模型）
  退出码：0=无变化 2=检测到变化 1=抓取失败
#>
param(
  [switch]$Init,
  [switch]$Force,
  [string]$Root = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$cfgPath     = Join-Path $Root 'config.json'
$stateDir    = Join-Path $Root 'state'
$logJsonl    = Join-Path $stateDir 'changes.jsonl'
$snapshotMd  = Join-Path $Root '快照.md'
$reportMd    = Join-Path $Root '变动记录.md'
$heartbeat   = Join-Path $stateDir 'last-run.txt'
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

$cfg = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$now = Get-Date

function Write-Utf8([string]$path, [string]$text) {
  [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
}
function R6([double]$v) { [math]::Round($v, 6) }
function R2([double]$v) { [math]::Round($v, 2) }

$fetchStatus = New-Object System.Collections.ArrayList

function Get-Json([string]$url, $headers) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    if ($headers) { $r = Invoke-WebRequest -Uri $url -Headers $headers -UseBasicParsing -TimeoutSec 30 }
    else { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 30 }
    $sw.Stop()
    [void]$fetchStatus.Add([pscustomobject]@{ src = $url; ok = $true; ms = $sw.ElapsedMilliseconds; note = ('HTTP ' + $r.StatusCode) })
    return ($r.Content | ConvertFrom-Json)
  } catch {
    $sw.Stop()
    $code = 'ERR'
    try { $code = $_.Exception.Response.StatusCode.value__ } catch { }
    [void]$fetchStatus.Add([pscustomobject]@{ src = $url; ok = $false; ms = $sw.ElapsedMilliseconds; note = ('HTTP ' + $code + ' ' + $_.Exception.Message) })
    return $null
  }
}

# ================= 0. 汇率（每次巡检都现查）=================
$fxCachePath = Join-Path $stateDir 'fx.json'
$fxRate   = $null
$fxSource = ''
$fxTime   = ''
$fxStale  = $false

$fxSources = @(
  @{ url = 'https://open.er-api.com/v6/latest/USD'; path = 'rates.CNY' },
  @{ url = 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json'; path = 'usd.cny' },
  @{ url = 'https://api.frankfurter.app/latest?from=USD&to=CNY'; path = 'rates.CNY' },
  @{ url = 'https://api.exchangerate-api.com/v4/latest/USD'; path = 'rates.CNY' }
)
function Get-Path($obj, [string]$path) {
  $cur = $obj
  foreach ($seg in $path.Split('.')) {
    if ($null -eq $cur) { return $null }
    $cur = $cur.$seg
  }
  return $cur
}

foreach ($src in $fxSources) {
  $j = Get-Json $src.url $null
  if (-not $j) { continue }
  $val = Get-Path $j $src.path
  if ($null -eq $val) { continue }
  $r = [double]$val
  if ($r -le 0 -or $r -gt 20) { continue }   # 明显离谱的值不采信
  $fxRate = $r
  $fxSource = ([uri]$src.url).Host
  $fxTime = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  break
}

if ($fxRate) {
  Write-Utf8 $fxCachePath ((@{ rate = $fxRate; source = $fxSource; at = $fxTime } | ConvertTo-Json))
} elseif (Test-Path -LiteralPath $fxCachePath) {
  # 所有源都失败：沿用上次汇率，并在快照里明确标注
  $c = Get-Content -LiteralPath $fxCachePath -Raw -Encoding UTF8 | ConvertFrom-Json
  $fxRate = [double]$c.rate
  $fxSource = '沿用上次（' + $c.source + '）'
  $fxTime = [string]$c.at
  $fxStale = $true
} else {
  $fxRate = 7.0   # 兜底常量，仅在所有源失败且从未成功过时使用
  $fxSource = '兜底常量'
  $fxTime = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  $fxStale = $true
  [void]$fetchStatus.Add([pscustomobject]@{ src = 'FX 汇率'; ok = $false; ms = 0; note = '全部汇率源失败且无缓存，使用兜底 7.0' })
}

function CNY([double]$usd) {
  $v = [math]::Round($usd * $fxRate, 4)
  if ($v -ge 1) { return $v.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture) }
  if ($v -ge 0.1) { return $v.ToString('0.000', [Globalization.CultureInfo]::InvariantCulture) }
  return $v.ToString('0.0000', [Globalization.CultureInfo]::InvariantCulture)
}

# ================= 0b. 价格带：DeepSeek 官方高峰 / 空闲 =================
# 官方规则：高峰为 UTC 01:00-04:00 与 06:00-10:00，周一至周五，排除中国法定节假日；
# 其余时段（含周末与节假日整天）为空闲，空闲价 = 高峰价的一半。
# 直连上游会跟着官方浮动，所以两个价格带必须分开建基线，否则每天两次的
# “价格翻倍”全是假警报（见 2026-12-04 17:27 那次）。
$utcNow   = (Get-Date).ToUniversalTime()
$utcHm    = $utcNow.ToString('HH:mm')
$utcDay   = $utcNow.DayOfWeek
$utcDate  = $utcNow.ToString('yyyy-MM-dd')
$days     = @('Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')
$isWorkday = -not ($utcDay -eq 'Saturday' -or $utcDay -eq 'Sunday')
$isHoliday = $false
if ($cfg.priceBands -and $cfg.priceBands.holidaysUTC) {
  if (@($cfg.priceBands.holidaysUTC) -contains $utcDate) { $isHoliday = $true }
}
$peakWindows = @(
  @{ s = '01:00'; e = '04:00' },
  @{ s = '06:00'; e = '10:00' }
)
$band = 'offpeak'
if ($isWorkday -and -not $isHoliday) {
  foreach ($w in $peakWindows) {
    if ($utcHm -ge $w.s -and $utcHm -lt $w.e) { $band = 'peak'; break }
  }
}
$bandLabel = '空闲'
if ($band -eq 'peak') { $bandLabel = '高峰' }
$otherBand = 'peak'
if ($band -eq 'peak') { $otherBand = 'offpeak' }
$basePath = Join-Path $stateDir ('baseline-' + $band + '.json')



# ================= 1. 预设（先取，才能知道当前绑定的底层模型） =================
$preset = $null
$presetVersions = @()
if ($cfg.preset -and $cfg.preset.slug) {
  $keyTxt = ''
  if ($cfg.preset.keyFile -and (Test-Path -LiteralPath $cfg.preset.keyFile)) {
    $keyTxt = (Get-Content -LiteralPath $cfg.preset.keyFile -Raw -Encoding UTF8).Trim()
  }
  if ($keyTxt) {
    $h = @{ Authorization = "Bearer $keyTxt" }
    $presetUrl = 'https://openrouter.ai/api/v1/presets/' + $cfg.preset.slug
    $pj = Get-Json $presetUrl $h
    if ($pj) {
      $v = $pj.data.designated_version
      $preset = [pscustomobject]@{
        slug          = [string]$pj.data.slug
        status        = [string]$pj.data.status
        updatedAt     = [string]$pj.data.updated_at
        version       = [int]$v.version
        model         = [string]$v.config.model
        only          = (@($v.config.provider.only) -join ', ')
        order         = (@($v.config.provider.order) -join ' > ')
        sortBy        = if ($v.config.provider.sort -is [string]) { [string]$v.config.provider.sort } else { [string]$v.config.provider.sort.by }
        maxPrice      = $(if ($null -eq $v.config.provider.max_price) { '未设置' } else {
                            $parts = @()
                            if ($null -ne $v.config.provider.max_price.prompt) { $parts += '输入≤' + (CNY ([double]$v.config.provider.max_price.prompt)) }
                            if ($null -ne $v.config.provider.max_price.completion) { $parts += '输出≤' + (CNY ([double]$v.config.provider.max_price.completion)) }
                            if ($parts.Count -eq 0) { '已设置' } else { $parts -join ' / ' }
                          })
        allowFallback = [string]$v.config.provider.allow_fallbacks
        systemPrompt  = if ($null -eq $v.system_prompt) { '未设置' } else { '已设置' }
      }
      $vj = Get-Json ($presetUrl + '/versions') $h
      if ($vj) {
        $presetVersions = @()
        foreach ($x in $vj.data) {
          $presetVersions += [pscustomobject]@{
            version = [int]$x.version
            at      = [string]$x.updated_at
            only    = (@($x.config.provider.only) -join ', ')
            mp      = (@($x.config.provider.max_price) | ForEach-Object { $_.completion }) -join ', '
            fb      = [string]$x.config.provider.allow_fallbacks
          }
        }
        $presetVersions = $presetVersions | Sort-Object version
      }
    }
  } else {
    [void]$fetchStatus.Add([pscustomobject]@{ src = 'preset'; ok = $false; ms = 0; note = '未找到 Key 文件' })
  }
}

# 巡检对象只认当前预设的 active 版本。预设暂时取不到时，依次用上次成功巡检的
# 模型、config.json 的 model 兜底；不再让一个写死/陈旧的模型名决定查谁。
$lastModelPath = Join-Path $stateDir 'last-model.json'
$lastModel = ''
if (Test-Path -LiteralPath $lastModelPath) {
  try { $lastModel = [string]((Get-Content -LiteralPath $lastModelPath -Raw -Encoding UTF8 | ConvertFrom-Json).model) } catch { }
}
$activeModel = ''
$modelSource = ''
if ($preset -and -not [string]::IsNullOrWhiteSpace($preset.model)) {
  $activeModel = $preset.model
  $modelSource = '预设 active 版本'
} elseif ($lastModel) {
  $activeModel = $lastModel
  $modelSource = '上次成功巡检（state/last-model.json）'
} else {
  $activeModel = [string]$cfg.model
  $modelSource = 'config.json 兜底'
}
if ([string]::IsNullOrWhiteSpace($activeModel)) {
  Write-Output '没有可巡检的模型：预设、last-model.json、config.json 里都取不到模型名'
  exit 1
}

# ================= 2. 端点 =================
$epUrl = "https://openrouter.ai/api/v1/models/$activeModel/endpoints"
$epJson = Get-Json $epUrl $null
if (-not $epJson) {
  $msg = '端点抓取失败，本次不比较、不改基线'
  Write-Utf8 (Join-Path $stateDir 'last-error.txt') ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $msg + "`n" + (($fetchStatus | ForEach-Object { $_.src + ' -> ' + $_.note }) -join "`n") + "`n")
  Write-Output $msg
  exit 1
}

$snap = @{}
$dupTags = 0
foreach ($e in $epJson.data.endpoints) {
  $tag = [string]$e.tag
  if (-not $tag) { $tag = [string]$e.provider_name }
  if ($cfg.ignoredTags -contains $tag) { continue }
  if ($snap.ContainsKey($tag)) { $dupTags++; continue }
  $snap[$tag] = [pscustomobject]@{
    tag      = $tag
    provider = [string]$e.provider_name
    prompt   = R6 ([double]$e.pricing.prompt * 1e6)
    cache    = R6 ([double]$e.pricing.input_cache_read * 1e6)
    output   = R6 ([double]$e.pricing.completion * 1e6)
    discount = [double]$e.pricing.discount
    quant    = [string]$e.quantization
    context  = [int64]$e.context_length
    maxout   = [int64]$e.max_completion_tokens
    status   = [string]$e.status
    uptime   = R2 ([double]$e.uptime_last_1d)
    tools    = [bool]($e.supported_parameters -contains 'tools')
  }
}
$modality = [string]$epJson.data.architecture.modality

# ================= 3. 模型族 =================
$famJson = Get-Json 'https://openrouter.ai/api/v1/models' $null
$family = @{}
if ($famJson) {
  foreach ($m in $famJson.data) {
    if ($m.id -like ($cfg.familyPrefix + '*')) {
      $family[$m.id] = [pscustomobject]@{
        id       = [string]$m.id
        created  = if ($m.created) { ([datetimeoffset]::FromUnixTimeSeconds([int64]$m.created)).ToLocalTime().ToString('yyyy-MM-dd') } else { '' }
        ctx      = [int64]$m.context_length
        prompt   = R6 ([double]$m.pricing.prompt * 1e6)
        output   = R6 ([double]$m.pricing.completion * 1e6)
        modality = [string]$m.architecture.modality
      }
    }
  }
}

$snapshotObject = [pscustomobject]@{
  capturedAt = $now.ToString('o')
  model      = $activeModel
  modelSource = $modelSource
  endpoints  = $snap
  family     = $family
  preset     = $preset
}
# 记住本次巡检对象：下次用来识别模型切换，也作为预设暂时取不到时的回退。
$lastModelObj = [pscustomobject]@{ model = $activeModel; source = $modelSource; seenAt = $now.ToString('o') }
Write-Utf8 $lastModelPath ($lastModelObj | ConvertTo-Json)
function Write-Heart([string]$status) {
  $pv = ''
  if ($preset) { $pv = ' preset=v' + $preset.version }
  Write-Utf8 $heartbeat ($status + ' | ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' | model=' + $activeModel + ' | band=' + $band + ' | endpoints=' + $snap.Count + ' family=' + $family.Count + $pv)
}
Write-Heart 'fetched'

# ================= 角色计算 =================
$caps = @{}
if ($cfg.capabilities) {
  foreach ($p in $cfg.capabilities.PSObject.Properties) { $caps[$p.Name] = [int]$p.Value.images }
}
function Get-Images([string]$tag) {
  if ($caps.ContainsKey($tag)) { return $caps[$tag] }
  return $null
}
# 同一供应商多 tag 时，角色榜只留最便宜的那个 tag
function Get-RoleTop([string]$roleKey, [int]$minImages, [int]$top) {
  $cand = @()
  foreach ($r in $snap.Values) {
    $img = Get-Images $r.tag
    if ($roleKey -eq 'C') {
      if ($null -eq $img -or $img -lt $minImages) { continue }
    } elseif ($roleKey -eq 'B') {
      if ($null -eq $img -or $img -lt 1) { continue }
    }
    $cand += $r
  }
  $seen = @{}
  $out = @()
  foreach ($r in ($cand | Sort-Object output)) {
    if ($seen.ContainsKey($r.provider)) { continue }
    $seen[$r.provider] = $true
    $out += $r
    if ($out.Count -ge $top) { break }
  }
  return $out
}
$roleA = Get-RoleTop 'A' 0 3
$roleB = Get-RoleTop 'B' 1 3
$roleC = Get-RoleTop 'C' ([int]$cfg.roles.C_min_images) 3

$official = $null
if ($cfg.officialTag -and $snap.ContainsKey($cfg.officialTag)) { $official = $snap[$cfg.officialTag] }

# 另一价格带的官方实测价（有历史基线才用得上）
$officialOther = $null
$obPath = Join-Path $stateDir ('baseline-' + $otherBand + '.json')
if (Test-Path -LiteralPath $obPath) {
  try {
    $ob = Get-Content -LiteralPath $obPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($ob.endpoints -and ($ob.endpoints.PSObject.Properties.Name -contains $cfg.officialTag)) {
      $officialOther = $ob.endpoints.($cfg.officialTag)
    }
  } catch { }
}

# 官方空闲价 / 高峰价：空闲恒为高峰的一半，所以当前带的值可以可靠推出另一带
$officialIdle  = $null
$officialPeak  = $null
if ($official) {
  if ($band -eq 'peak') { $officialPeak = $official; $officialIdle = [pscustomobject]@{ prompt = $official.prompt / 2; cache = $official.cache / 2; output = $official.output / 2 } }
  else { $officialIdle = $official; $officialPeak = [pscustomobject]@{ prompt = $official.prompt * 2; cache = $official.cache * 2; output = $official.output * 2 } }
  # 另一带若已有实测基线，用它校正推算值
  if ($officialOther) {
    if ($band -eq 'peak') { $officialIdle = $officialOther }
    else { $officialPeak = $officialOther }
  }
}

# ================= 初始化 =================
$isInit = $false
if ($Init -or -not (Test-Path -LiteralPath $basePath)) {
  $isInit = $true
  Write-Utf8 $basePath ($snapshotObject | ConvertTo-Json -Depth 8)
}

$base = $null
if (-not $isInit -and -not $Force -and (Test-Path -LiteralPath $basePath)) {
  $base = Get-Content -LiteralPath $basePath -Raw -Encoding UTF8 | ConvertFrom-Json
}

$alerts = New-Object System.Collections.ArrayList
function Add-Alert([string]$kind, [string]$tag, [string]$detail) {
  [void]$alerts.Add([pscustomobject]@{ kind = $kind; tag = $tag; detail = $detail })
}

# 模型切换：本次实际用的模型和上次不同。端点价格只能与同模型基线比较，
# 否则换模型后的第一批 NEW/GONE/PRICE 会全是把两个模型混在一起比的假警报。
$prevModel = $lastModel
if (-not $prevModel -and $base) { $prevModel = [string]$base.model }
$modelSwitched = [bool]($prevModel -and ([string]$prevModel -ne $activeModel))
$baseModelMatches = [bool]($base -and ([string]$base.model -eq $activeModel))
if ($modelSwitched) {
  Add-Alert 'MODEL' $activeModel ('巡检对象切换：' + $prevModel + ' -> ' + $activeModel + '（来源：' + $modelSource + '）；按新模型重建端点基线')
}

# ================= 比对 =================
if ($base) {
  if ($baseModelMatches) {
    $baseMap = @{}
    foreach ($p in $base.endpoints.PSObject.Properties) { $baseMap[$p.Name] = $p.Value }

    foreach ($tag in @($snap.Keys)) {
      $n = $snap[$tag]
      if (-not $baseMap.ContainsKey($tag)) {
        Add-Alert 'NEW' $tag ('新端点上线 ' + $n.provider + '：输入 ' + (CNY $n.prompt) + ' / 缓存 ' + (CNY $n.cache) + ' / 输出 ' + (CNY $n.output) + ' / ' + $n.quant)
        continue
      }
      $o = $baseMap[$tag]
      foreach ($f in @('prompt', 'cache', 'output')) {
        $ov = [double]$o.$f; $nv = [double]$n.$f
        if ($ov -ne $nv) {
          $pct = 0; if ($ov -ne 0) { $pct = ($nv - $ov) / $ov * 100 }
          $sgn = ''; if ($pct -gt 0) { $sgn = '+' }
          $dir = '跌'; if ($nv -gt $ov) { $dir = '涨' }
          Add-Alert 'PRICE' $tag ($n.provider + ' ' + $f + ' ' + (CNY $ov) + ' -> ' + (CNY $nv) + '（' + $dir + ' ' + $sgn + (R2 $pct) + '%）')
        }
      }
      if ("$($o.quant)" -ne "$($n.quant)") { Add-Alert 'QUANT' $tag ($n.provider + ' 量化精度 ' + $o.quant + ' -> ' + $n.quant) }
      if ([double]$o.discount -ne [double]$n.discount) { Add-Alert 'PRICE' $tag ($n.provider + ' 折扣 ' + $o.discount + ' -> ' + $n.discount) }
      if ([int64]$o.context -ne [int64]$n.context) { Add-Alert 'CAP' $tag ($n.provider + ' 上下文 ' + $o.context + ' -> ' + $n.context) }
      if ([int64]$o.maxout -ne [int64]$n.maxout) { Add-Alert 'CAP' $tag ($n.provider + ' 最大输出 ' + $o.maxout + ' -> ' + $n.maxout) }
      if ([bool]$o.tools -ne [bool]$n.tools) { Add-Alert 'CAP' $tag ($n.provider + ' 工具调用 ' + $o.tools + ' -> ' + $n.tools) }
      if ("$($o.status)" -ne "$($n.status)") { Add-Alert 'STATUS' $tag ($n.provider + ' 状态 ' + $o.status + ' -> ' + $n.status) }
    }
    foreach ($tag in @($baseMap.Keys)) {
      if (-not $snap.ContainsKey($tag)) { Add-Alert 'GONE' $tag ('端点下线/摘除：' + $baseMap[$tag].provider) }
    }
  }

  # 模型族（只在本次抓取成功时比较，避免抓取失败被误判成“全线下架”）
  if ($famJson) {
    $bFam = @{}
    foreach ($p in $base.family.PSObject.Properties) { $bFam[$p.Name] = $p.Value }
    foreach ($id in @($family.Keys)) {
      if (-not $bFam.ContainsKey($id)) { Add-Alert 'NEWMODEL' $id ('模型族新版本上新：' + $id + '（' + $family[$id].created + '，输入 ' + (CNY $family[$id].prompt) + ' / 输出 ' + (CNY $family[$id].output) + '）') }
    }
    foreach ($id in @($bFam.Keys)) {
      if (-not $family.ContainsKey($id)) { Add-Alert 'GONEMODEL' $id ('模型族下架：' + $id) }
    }
  }

  # 预设
  if ($base.preset -and $preset) {
    if ([int]$base.preset.version -ne [int]$preset.version) {
      Add-Alert 'PRESET' $preset.slug ('预设升到 v' + $preset.version + '（原 v' + $base.preset.version + '）：only=' + $preset.only + '；order=' + $preset.order + '；fallback=' + $preset.allowFallback + '；max_price=' + $preset.maxPrice)
    }
    if ($base.preset.model -ne $preset.model) { Add-Alert 'PRESET' $preset.slug ('预设底层模型 ' + $base.preset.model + ' -> ' + $preset.model) }
    if ($base.preset.only -ne $preset.only) { Add-Alert 'PRESET' $preset.slug ('预设允许列表变更为 ' + $(if ([string]::IsNullOrWhiteSpace($preset.only)) { '（空 = 不限制）' } else { $preset.only })) }
    if ($base.preset.order -ne $preset.order) { Add-Alert 'PRESET' $preset.slug ('预设顺序变更为 ' + $(if ([string]::IsNullOrWhiteSpace($preset.order)) { '（空 = 按价格自动）' } else { $preset.order })) }
    if ($base.preset.allowFallback -ne $preset.allowFallback) { Add-Alert 'PRESET' $preset.slug ('allow_fallbacks ' + $base.preset.allowFallback + ' -> ' + $preset.allowFallback) }
    if ($base.preset.maxPrice -ne $preset.maxPrice) { Add-Alert 'PRESET' $preset.slug ('max_price ' + $base.preset.maxPrice + ' -> ' + $preset.maxPrice) }
  } elseif ($preset -and -not $base.preset) {
    Add-Alert 'PRESET' $preset.slug ('首次取到预设 v' + $preset.version + '，开始监控其变化')
  }
}

# ================= 快照文档 =================
$L = New-Object System.Collections.ArrayList
$stamp = $now.ToString('yyyy-MM-dd HH:mm:ss')
[void]$L.Add('# DeepSeek V4.1 Flash · 供应商 / 模型 / 预设 快照')
[void]$L.Add('')
[void]$L.Add('> 抓取于 **' + $stamp + '** · 由 `openrouter-price-monitor` 自动生成 · 不消耗任何 token')
[void]$L.Add('')
[void]$L.Add('> 巡检模型：`' + $activeModel + '`（来源：' + $modelSource + '）')
[void]$L.Add('')
[void]$L.Add('单位：**人民币元 / 百万 token**。官方对照 = OpenRouter 目录里的 `' + $cfg.officialTag + '` 直连端点。')
[void]$L.Add('')
$fxNote = '汇率：1 USD = **' + $fxRate + ' CNY**（来源 ' + $fxSource + '，取于 ' + $fxTime + '）'
if ($fxStale) { $fxNote = $fxNote + '　⚠️ 本次汇率查询失败，沿用上次' }
[void]$L.Add($fxNote)
[void]$L.Add('')
$bandNote = '官方价格带：**' + $bandLabel + '**（UTC ' + $utcHm + ' ' + $days[[int]$utcDay] + '；高峰 = UTC 01:00-04:00 与 06:00-10:00 的工作日，空闲价 = 高峰的一半）'
[void]$L.Add($bandNote)
[void]$L.Add('')
if ($official) {
  $refNote = '官方**空闲价**：输入 ' + (CNY $officialIdle.prompt) + ' / 缓存 ' + (CNY $officialIdle.cache) + ' / 输出 ' + (CNY $officialIdle.output)
  $refNote2 = '官方**高峰价**：输入 ' + (CNY $officialPeak.prompt) + ' / 缓存 ' + (CNY $officialPeak.cache) + ' / 输出 ' + (CNY $officialPeak.output)
  if ($officialOther) { $refNote = $refNote + '　（空闲带为实测）'; $refNote2 = $refNote2 + '　（高峰带为实测）' } else { $refNote2 = $refNote2 + '　（推算）' }
  [void]$L.Add($refNote)
  [void]$L.Add('')
  [void]$L.Add($refNote2)
  [void]$L.Add('')
}
[void]$L.Add('> 各价格带分开建基线：**跨价格带不比较**，所以官方（及跟随官方浮动的直连上游）每天两次的翻倍/减半不会再触发提醒。')
[void]$L.Add('')

# --- 1 预设路由 ---
[void]$L.Add('## 1. 你现在在用什么（OpenRouter 预设路由）')
[void]$L.Add('')
if ($preset) {
  [void]$L.Add('| 字段 | 值 |')
  [void]$L.Add('|---|---|')
  [void]$L.Add('| 预设 | `' + $preset.slug + '`（' + $preset.status + '） |')
  [void]$L.Add('| 当前版本 | **v' + $preset.version + '**，更新于 ' + $preset.updatedAt + ' |')
  [void]$L.Add('| 底层模型 | `' + $preset.model + '` |')
  [void]$L.Add('| 允许列表 only | ' + $(if ([string]::IsNullOrWhiteSpace($preset.only)) { '_未设置_（不限制供应商，全部端点参与）' } else { $preset.only }) + ' |')
  [void]$L.Add('| 尝试顺序 order | ' + $preset.order + ' |')
  [void]$L.Add('| 排序策略 sort | by=' + $preset.sortBy + ' |')
  [void]$L.Add('| allow_fallbacks | ' + $preset.allowFallback + '（false = 列表外不兜底；列表内仍按 order 逐个重试） |')
  [void]$L.Add('| max_price 封顶 | ' + $preset.maxPrice + '（超出上限的端点直接不参与路由；全部超限时请求失败，不会偷偷用贵的） |')
  [void]$L.Add('| system prompt | ' + $preset.systemPrompt + ' |')
  [void]$L.Add('')
  [void]$L.Add('版本历史：')
  [void]$L.Add('')
  [void]$L.Add('| 版本 | 时间 | only | 输出封顶 USD/M | allow_fallbacks |')
  [void]$L.Add('|---:|---|---|---:|---|')
  foreach ($v in $presetVersions) {
    [void]$L.Add('| v' + $v.version + ' | ' + $v.at + ' | ' + $v.only + ' | ' + $v.mp + ' | ' + $v.fb + ' |')
  }
} else {
  [void]$L.Add('_本次未取到预设（Key 文件缺失或接口失败），见第 6 节采集状态。_')
}
[void]$L.Add('')

# --- 2 三角色 ---
[void]$L.Add('## 2. 三角色当前最优（据已实测的图片能力计算）')
[void]$L.Add('')
function Add-RoleRow([string]$title, [string]$req, $rows) {
  [void]$L.Add('### ' + $title + '（' + $req + '）')
  [void]$L.Add('')
  if ($rows.Count -eq 0) {
    [void]$L.Add('_暂无满足条件的端点（能力表里还没有实测数据）。_')
    [void]$L.Add('')
    return
  }
  [void]$L.Add('| # | 供应商 | tag | 输出 | 未缓存输入 | 缓存命中 | 精度 | 上下文 | 最大输出 | 图片上限 | 在线率 |')
  [void]$L.Add('|---|---|---|---:|---:|---:|---|---:|---:|---|---:|')
  $i = 0
  foreach ($r in $rows) {
    $i++
    $img = Get-Images $r.tag
    $imgTxt = '未实测'
    if ($null -ne $img) { if ($img -eq 0) { $imgTxt = '不支持' } else { $imgTxt = [string]$img + ' 张' } }
    [void]$L.Add('| ' + $i + ' | ' + $r.provider + ' | ' + $r.tag + ' | ' + (CNY $r.output) + ' | ' + (CNY $r.prompt) + ' | ' + (CNY $r.cache) + ' | ' + $r.quant + ' | ' + $r.context + ' | ' + $r.maxout + ' | ' + $imgTxt + ' | ' + $r.uptime + '% |')
  }
  [void]$L.Add('')
}
Add-RoleRow 'A · 纯文本最便宜' '文本即可，无所谓图片' $roleA
Add-RoleRow 'B · 轻量多模态' '能收图即可，张数少也没关系' $roleB
Add-RoleRow 'C · 兜底（多图不限）' ('图片上限 >= ' + $cfg.roles.C_min_images + ' 张') $roleC

# 单点依赖提示
$roleOwners = @()
if ($roleA.Count -gt 0) { $roleOwners += [pscustomobject]@{ role = 'A'; provider = $roleA[0].provider } }
if ($roleB.Count -gt 0) { $roleOwners += [pscustomobject]@{ role = 'B'; provider = $roleB[0].provider } }
if ($roleC.Count -gt 0) { $roleOwners += [pscustomobject]@{ role = 'C'; provider = $roleC[0].provider } }
$dupe = $roleOwners | Group-Object provider | Where-Object { $_.Count -gt 1 }
if ($dupe) {
  [void]$L.Add('**单点依赖提醒**：')
  foreach ($d in $dupe) {
    $roles = ($d.Group | ForEach-Object { $_.role }) -join ' + '
    [void]$L.Add('- `' + $d.Name + '` 同时承担 ' + $roles + ' —— 它一涨价或出故障，你的多个角色同时失去最优解。')
  }
  [void]$L.Add('')
}

# --- 3 端点全表 ---
[void]$L.Add('## 3. 端点全表（' + $snap.Count + ' 个端点 / ' + (($snap.Values | Select-Object -ExpandProperty provider -Unique).Count) + ' 家供应商）')
[void]$L.Add('')
[void]$L.Add('「相对官方」按输出价与**官方空闲价** ' + $(if ($officialIdle) { (CNY $officialIdle.output) } else { '?' }) + ' 比较（空闲价不随当前时段变化，便于跨时段对比）。「折扣」非 0 表示 OpenRouter 标注的促销价，撤掉即涨。')
[void]$L.Add('')
[void]$L.Add('| 供应商 | tag | 未缓存输入 | 缓存命中 | 输出 | 相对官方 | 折扣 | 精度 | 上下文 | 最大输出 | 图片 | 在线率 | 工具 | 状态 |')
[void]$L.Add('|---|---|---:|---:|---:|---:|---:|---|---:|---:|---|---:|---|---|')
foreach ($r in ($snap.Values | Sort-Object output)) {
  $ratio = '-'
  if ($officialIdle -and [double]$officialIdle.output -gt 0) {
    $pct = (1 - ([double]$r.output / [double]$officialIdle.output)) * 100
    if ($pct -ge 0) { $ratio = '省 ' + (R2 $pct) + '%' } else { $ratio = '贵 ' + (R2 (-$pct)) + '%' }
  }
  $img = Get-Images $r.tag
  $imgTxt = '未实测'
  if ($null -ne $img) { if ($img -eq 0) { $imgTxt = '不支持' } else { $imgTxt = [string]$img + ' 张' } }
  $st = '正常'; if ("$($r.status)" -ne '0') { $st = 'status=' + $r.status }
  $tl = '否'; if ($r.tools) { $tl = '是' }
  $disc = '-'; if ([double]$r.discount -ne 0) { $disc = [string]$r.discount }
  [void]$L.Add('| ' + $r.provider + ' | ' + $r.tag + ' | ' + (CNY $r.prompt) + ' | ' + (CNY $r.cache) + ' | ' + (CNY $r.output) + ' | ' + $ratio + ' | ' + $disc + ' | ' + $r.quant + ' | ' + $r.context + ' | ' + $r.maxout + ' | ' + $imgTxt + ' | ' + $r.uptime + '% | ' + $tl + ' | ' + $st + ' |')
}
[void]$L.Add('')

# --- 4 模型族 ---
[void]$L.Add('## 4. 模型族版本时间线（' + $cfg.familyPrefix + '*，共 ' + $family.Count + ' 个）')
[void]$L.Add('')
[void]$L.Add('你用的模型是否还是最新快照、有没有新版本或更便宜的 batch 通道，看这张表。')
[void]$L.Add('')
[void]$L.Add('| 模型 id | 上线 | 输入 | 输出 | 上下文 | 模态 |')
[void]$L.Add('|---|---|---:|---:|---:|---|')
foreach ($m in ($family.Values | Sort-Object created)) {
  $mark = ''
  if ($activeModel -eq $m.id) { $mark = ' **← 你在用**' }
  [void]$L.Add('| `' + $m.id + '`' + $mark + ' | ' + $m.created + ' | ' + (CNY $m.prompt) + ' | ' + (CNY $m.output) + ' | ' + $m.ctx + ' | ' + $m.modality + ' |')
}
[void]$L.Add('')

# --- 5 能力表 ---
[void]$L.Add('## 5. 图片能力实测表 + 待实测清单')
[void]$L.Add('')
[void]$L.Add('图片张数不在任何公开 API 里，只能实测。这里是唯一的人工事实来源。')
[void]$L.Add('')
if ($caps.Count -gt 0) {
  [void]$L.Add('| tag | 供应商 | 图片上限 | 依据 |')
  [void]$L.Add('|---|---|---|---:|')
  foreach ($k in ($caps.Keys | Sort-Object)) {
    $prov = $k
    if ($snap.ContainsKey($k)) { $prov = $snap[$k].provider }
    $v = '不支持'
    if ($caps[$k] -gt 0) { $v = [string]$caps[$k] + ' 张' }
    [void]$L.Add('| ' + $k + ' | ' + $prov + ' | ' + $v + ' | 人工实测 |')
  }
  [void]$L.Add('')
}
$unknown = @($snap.Values | Where-Object { -not $caps.ContainsKey($_.tag) })
if ($unknown.Count -gt 0) {
  [void]$L.Add('待实测（有能力但还没验证图片张数）：' + $unknown.Count + ' 个端点。')
  [void]$L.Add('')
  $names = ($unknown | Sort-Object output | Select-Object -First 12 | ForEach-Object { $_.provider + ' (' + $_.tag + ', 输出 ' + (CNY $_.output) + ')' }) -join '、'
  [void]$L.Add($names)
  [void]$L.Add('')
}

# --- 6 采集状态 ---
[void]$L.Add('## 6. 采集状态')
[void]$L.Add('')
[void]$L.Add('| 数据源 | 结果 | 耗时 |')
[void]$L.Add('|---|---|---:|')
foreach ($f in $fetchStatus) {
  $ok = '失败'; if ($f.ok) { $ok = '成功' }
  [void]$L.Add('| `' + $f.src.Replace('https://openrouter.ai/api/v1', '').Replace('https://', '') + '` | ' + $ok + ' ' + $f.note + ' | ' + $f.ms + ' ms |')
}
[void]$L.Add('')
if ($dupTags -gt 0) { [void]$L.Add('注：本次有 ' + $dupTags + ' 个端点因 tag 重复被合并（同供应商同名变体）。') }
[void]$L.Add('')
[void]$L.Add('模态：`' + $modality + '`。巡检模型：`' + $activeModel + '`（来源：' + $modelSource + '）。')

Write-Utf8 $snapshotMd ((($L -join "`n") + "`n"))

if ($isInit) {
  Write-Heart 'INIT'
  Write-Output ('基线已建立：' + $activeModel + ' / ' + $snap.Count + ' 个端点 / ' + $family.Count + ' 个模型 / 预设 ' + $(if ($preset) { 'v' + $preset.version } else { '未取到' }) + '；快照已写入 快照.md')
  exit 0
}

# ================= 变动记录 =================
$hasChange = $alerts.Count -gt 0
$needsBaselineWrite = $modelSwitched -or ($base -and -not $baseModelMatches)
if ($hasChange) {
  Write-Heart ('CHANGED(' + $alerts.Count + ')')
  $block = New-Object System.Collections.ArrayList
  [void]$block.Add('## ' + $stamp + '  检测到 ' + $alerts.Count + ' 项变化')
  [void]$block.Add('')
  foreach ($a in $alerts) { [void]$block.Add('- **' + $a.kind + '** `' + $a.tag + '` — ' + $a.detail) }

  $existing = ''
  if (Test-Path -LiteralPath $reportMd) { $existing = Get-Content -LiteralPath $reportMd -Raw -Encoding UTF8 }
  if (-not $existing) {
    $existing = "# 变动记录`n`n模型：``" + $activeModel + "``　数据源：端点 API（免 Key）+ 模型列表（免 Key）+ 预设接口（需 Key）`n`n"
  }
  Write-Utf8 $reportMd ($existing + ($block -join "`n") + "`n`n")

  foreach ($a in $alerts) {
    $line = [pscustomobject]@{ at = $now.ToString('o'); kind = $a.kind; tag = $a.tag; detail = $a.detail } | ConvertTo-Json -Compress
    Add-Content -LiteralPath $logJsonl -Value $line -Encoding UTF8
  }
  Write-Utf8 $basePath ($snapshotObject | ConvertTo-Json -Depth 8)
}
if ($needsBaselineWrite -and -not $hasChange) {
  # 当前价格带的旧基线属于上一个模型：直接换成新模型的，不拿两个模型的价格互相比较。
  Write-Utf8 $basePath ($snapshotObject | ConvertTo-Json -Depth 8)
  Write-Heart 'REBASED'
  Write-Output ('模型基线已重建：' + $activeModel + '（' + $snap.Count + ' 端点 / ' + $family.Count + ' 模型，来源：' + $modelSource + '），快照已刷新')
  exit 0
}

# ================= 通知 =================
if ($hasChange) {
  $head = (($alerts | Select-Object -First 3) | ForEach-Object { $_.detail }) -join ' / '
  $title = '供应商情报变动 (' + $alerts.Count + ')'
  if ($cfg.notify.balloon) {
    try {
      # 交给 notify.ps1：点横幅直接打开报告（变动记录）
      $notify = Join-Path $PSScriptRoot 'notify.ps1'
      $reportPath = Join-Path $PSScriptRoot '变动记录.md'
      $clean = { param($s) ($s -replace '\r?\n', ' ' -replace '"', "'") }
      $argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $notify + '"' +
                  ' -Title "' + (& $clean $title) + '" -Text "' + (& $clean $head) + '"' +
                  ' -Report "' + $reportPath + '" -TimeoutSeconds 120'
      Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList $argLine
    } catch {
      Write-Output ('通知失败（气泡）: ' + $_.Exception.Message)
    }
  }
  Write-Output $title
  foreach ($a in $alerts) { Write-Output ('  [' + $a.kind + '] ' + $a.tag + ' — ' + $a.detail) }
  exit 2
}

Write-Heart 'OK'
Write-Output ('无变化（' + $activeModel + ' / ' + $snap.Count + ' 端点 / ' + $family.Count + ' 模型' + $(if ($preset) { ' / 预设 v' + $preset.version } else { '' }) + '），快照已刷新')
exit 0
