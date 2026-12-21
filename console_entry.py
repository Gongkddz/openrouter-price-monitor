import sys


if __name__ == "__main__":
    # DSH plugin / automation mode: no window, JSON result via --json-out.
    # Usage: OR-Console.exe --cli optimize [--apply] --json-out result.json
    if len(sys.argv) > 1 and sys.argv[1] == "--cli":
        from or_console.cli import main as cli_main

        raise SystemExit(cli_main(sys.argv[2:]))
    from or_console.desktop import main as desktop_main

    desktop_main()
