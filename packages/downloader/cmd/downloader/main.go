// Command downloader fetches media from external platforms behind a small,
// scriptable command-line interface.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/fangorodev/kalli-chore/packages/downloader/internal/fetch"
)

const (
	binaryName = "downloader"
	version    = "0.1.0"

	exitSuccess = 0
	exitFailure = 1
	exitUsage   = 2
)

const rootUsage = `downloader - media download utilities

Usage:
  downloader <command> [options]

Commands:
  fetch     Fetch a single Instagram reel to a local file.
  help      Show this help.
  version   Print the downloader version.

Run 'downloader help fetch' for command options.
`

const fetchUsage = `Fetch a single Instagram reel to a local file.

Usage:
  downloader fetch <url> [options]

Options:
  -o, --output <path>   Destination file or existing directory. Required.
      --cookies <file>  Netscape cookies.txt for login-gated content.
      --audio-wav       Extract 16 kHz mono PCM WAV instead of raw media.
  -h, --help            Show this help.

Accepted URLs: instagram.com, www.instagram.com, and m.instagram.com paths
/reel/, /reels/, and /p/. URLs are canonicalized to
https://www.instagram.com/reel/<id>/ and query parameters are stripped.

Requires yt-dlp (override with KALLICHORE_YTDLP_BIN) and, for --audio-wav,
ffmpeg (override with KALLICHORE_FFMPEG_BIN).
`

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, rootUsage)
		return exitUsage
	}

	switch args[0] {
	case "help", "-h", "--help":
		if len(args) > 1 && args[1] == "fetch" {
			fmt.Fprint(stdout, fetchUsage)
			return exitSuccess
		}

		fmt.Fprint(stdout, rootUsage)
		return exitSuccess
	case "version", "-v", "--version":
		fmt.Fprintf(stdout, "%s %s\n", binaryName, version)
		return exitSuccess
	case "fetch":
		return runFetch(args[1:], stdout, stderr)
	default:
		fmt.Fprintf(stderr, "unknown command: %s\n\n%s", args[0], rootUsage)
		return exitUsage
	}
}

type fetchFlags struct {
	urls     []string
	output   string
	cookies  string
	audioWAV bool
	help     bool
}

func runFetch(args []string, stdout, stderr io.Writer) int {
	flags, err := parseFetchFlags(args)

	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		fmt.Fprint(stderr, "Run 'downloader help fetch' for usage.\n")
		return exitUsage
	}

	if flags.help {
		fmt.Fprint(stdout, fetchUsage)
		return exitSuccess
	}

	if flags.output == "" {
		fmt.Fprintf(stderr, "%s: missing required option: --output\n", binaryName)
		fmt.Fprint(stderr, "Run 'downloader help fetch' for usage.\n")
		return exitUsage
	}

	if len(flags.urls) == 0 {
		fmt.Fprintf(stderr, "%s: missing URL\n", binaryName)
		fmt.Fprint(stderr, "Run 'downloader help fetch' for usage.\n")
		return exitUsage
	}

	if len(flags.urls) > 1 {
		fmt.Fprintf(stderr, "%s: expected a single URL, got %d\n", binaryName, len(flags.urls))
		fmt.Fprint(stderr, "Run 'downloader help fetch' for usage.\n")
		return exitUsage
	}

	target, err := fetch.Run(fetch.Options{
		URL:      flags.urls[0],
		Output:   flags.output,
		Cookies:  flags.cookies,
		AudioWAV: flags.audioWAV,
	})

	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		return exitFailure
	}

	fmt.Fprintf(stdout, "Wrote %s\n", target)
	return exitSuccess
}

func parseFetchFlags(args []string) (fetchFlags, error) {
	var flags fetchFlags
	endOfFlags := false

	for index := 0; index < len(args); index++ {
		arg := args[index]

		if endOfFlags || arg == "-" || !strings.HasPrefix(arg, "-") {
			flags.urls = append(flags.urls, arg)
			continue
		}

		switch {
		case arg == "--":
			endOfFlags = true
		case arg == "-h" || arg == "--help":
			flags.help = true
			return flags, nil
		case arg == "-o" || arg == "--output":
			value, next, err := optionValue(arg, args, index)

			if err != nil {
				return flags, err
			}

			flags.output = value
			index = next
		case strings.HasPrefix(arg, "--output="):
			flags.output = strings.TrimPrefix(arg, "--output=")
		case strings.HasPrefix(arg, "-o="):
			flags.output = strings.TrimPrefix(arg, "-o=")
		case arg == "--cookies":
			value, next, err := optionValue(arg, args, index)

			if err != nil {
				return flags, err
			}

			if value == "" {
				return flags, errors.New("--cookies requires a value")
			}

			flags.cookies = value
			index = next
		case strings.HasPrefix(arg, "--cookies="):
			value := strings.TrimPrefix(arg, "--cookies=")

			if value == "" {
				return flags, errors.New("--cookies requires a value")
			}

			flags.cookies = value
		case arg == "--audio-wav":
			flags.audioWAV = true
		default:
			return flags, fmt.Errorf("unknown option: %s", arg)
		}
	}

	return flags, nil
}

func optionValue(name string, args []string, index int) (string, int, error) {
	if index+1 >= len(args) {
		return "", index, errors.New(name + " requires a value")
	}

	return args[index+1], index + 1, nil
}
