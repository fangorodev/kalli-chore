package main

import (
	"bytes"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

const fakeYtDlpSuccess = `#!/bin/sh
set -eu
out=""
prev=""
for arg in "$@"; do
  if [ -n "${FAKE_ARG_LOG:-}" ]; then printf 'yt-dlp:%s\n' "$arg" >> "$FAKE_ARG_LOG"; fi
  if [ "$prev" = "-o" ] || [ "$prev" = "--output" ]; then out="$arg"; fi
  prev="$arg"
done
if [ -z "$out" ]; then
  echo "fake yt-dlp: missing output" >&2
  exit 1
fi
printf 'fake-media-bytes' > "$out"
`

const fakeYtDlpFailure = `#!/bin/sh
set -eu
out=""
cookies=""
prev=""
for arg in "$@"; do
  if [ -n "${FAKE_ARG_LOG:-}" ]; then printf 'yt-dlp:%s\n' "$arg" >> "$FAKE_ARG_LOG"; fi
  if [ "$prev" = "-o" ] || [ "$prev" = "--output" ]; then out="$arg"; fi
  if [ "$prev" = "--cookies" ]; then cookies="$arg"; fi
  prev="$arg"
done
if [ -n "${FAKE_YTDLP_WRITE_PARTIAL:-}" ] && [ -n "$out" ]; then
  printf 'partial' > "$out"
fi
if [ -n "${FAKE_ERROR_STDERR:-}" ]; then
  printf '%s\n' "$FAKE_ERROR_STDERR" | sed "s|@COOKIES@|$cookies|g" >&2
fi
exit 1
`

const fakeFFmpegSuccess = `#!/bin/sh
set -eu
input=""
out=""
prev=""
for arg in "$@"; do
  if [ -n "${FAKE_ARG_LOG:-}" ]; then printf 'ffmpeg:%s\n' "$arg" >> "$FAKE_ARG_LOG"; fi
  if [ "$prev" = "-i" ]; then input="$arg"; fi
  out="$arg"
  prev="$arg"
done
if [ -z "$input" ] || [ -z "$out" ]; then
  echo "fake ffmpeg: missing input or output" >&2
  exit 1
fi
printf 'fake-wav-bytes' > "$out"
`

const fakeFFmpegFailure = `#!/bin/sh
echo "fake ffmpeg conversion error" >&2
exit 2
`

func requireUnix(t *testing.T) {
	t.Helper()

	if runtime.GOOS == "windows" {
		t.Skip("fake tool scripts require a Unix shell")
	}
}

func writeFakeTool(t *testing.T, dir, name, script string) string {
	t.Helper()

	path := filepath.Join(dir, name)

	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("write fake tool %s: %v", name, err)
	}

	return path
}

func readLog(t *testing.T, path string) []string {
	t.Helper()

	data, err := os.ReadFile(path)

	if os.IsNotExist(err) {
		return nil
	}

	if err != nil {
		t.Fatalf("read log: %v", err)
	}

	trimmed := strings.TrimSpace(string(data))

	if trimmed == "" {
		return nil
	}

	return strings.Split(trimmed, "\n")
}

func containsLine(lines []string, want string) bool {
	for _, line := range lines {
		if line == want {
			return true
		}
	}

	return false
}

func TestRunWithoutCommandPrintsUsage(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run(nil, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "Usage:") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunHelp(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"help"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	if !strings.Contains(stdout.String(), "fetch") {
		t.Fatalf("stdout = %q", stdout.String())
	}

	stdout.Reset()

	if code := run([]string{"help", "fetch"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	if !strings.Contains(stdout.String(), "--cookies") || !strings.Contains(stdout.String(), "--audio-wav") {
		t.Fatalf("stdout = %q", stdout.String())
	}

	stdout.Reset()

	if code := run([]string{"fetch", "--help"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	if !strings.Contains(stdout.String(), "downloader fetch <url>") {
		t.Fatalf("stdout = %q", stdout.String())
	}
}

func TestRunVersion(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"version"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	want := binaryName + " " + version + "\n"

	if stdout.String() != want {
		t.Fatalf("stdout = %q, want %q", stdout.String(), want)
	}
}

func TestRunUnknownCommand(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"nope"}, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "unknown command: nope") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunFetchDownloadsRawMedia(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpSuccess)
	output := filepath.Join(dir, "reel.mp4")
	logPath := filepath.Join(dir, "args.log")

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("FAKE_ARG_LOG", logPath)

	var stdout, stderr bytes.Buffer

	inputURL := "https://m.instagram.com/reels/Reel123/?igsh=tracking#fragment"
	code := run([]string{"fetch", inputURL, "-o", output}, &stdout, &stderr)

	if code != exitSuccess {
		t.Fatalf("exit code = %d, stderr = %q", code, stderr.String())
	}

	if stdout.String() != "Wrote "+output+"\n" {
		t.Fatalf("stdout = %q", stdout.String())
	}

	if stderr.String() != "" {
		t.Fatalf("stderr = %q", stderr.String())
	}

	data, err := os.ReadFile(output)

	if err != nil {
		t.Fatalf("read output: %v", err)
	}

	if string(data) != "fake-media-bytes" {
		t.Fatalf("output = %q", data)
	}

	log := readLog(t, logPath)

	if !containsLine(log, "yt-dlp:--no-playlist") {
		t.Fatalf("expected --no-playlist in %v", log)
	}

	if !containsLine(log, "yt-dlp:https://www.instagram.com/reel/Reel123/") {
		t.Fatalf("expected canonical URL in %v", log)
	}

	if containsLine(log, "yt-dlp:"+inputURL) {
		t.Fatalf("expected original URL to be canonicalized, got %v", log)
	}
}

func TestRunFetchWritesIntoDirectoryAndExtractsWavWithCookies(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpSuccess)
	ffmpeg := writeFakeTool(t, dir, "fake-ffmpeg", fakeFFmpegSuccess)
	outputDir := filepath.Join(dir, "out")
	cookies := filepath.Join(dir, "secret-cookies.txt")
	logPath := filepath.Join(dir, "args.log")

	if err := os.Mkdir(outputDir, 0o755); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(cookies, []byte("# Netscape HTTP Cookie File\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("KALLICHORE_FFMPEG_BIN", ffmpeg)
	t.Setenv("FAKE_ARG_LOG", logPath)

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/p/Post42/?utm_source=ig",
		"--cookies", cookies,
		"--audio-wav",
		"-o", outputDir,
	}, &stdout, &stderr)

	if code != exitSuccess {
		t.Fatalf("exit code = %d, stderr = %q", code, stderr.String())
	}

	target := filepath.Join(outputDir, "Post42.wav")

	if stdout.String() != "Wrote "+target+"\n" {
		t.Fatalf("stdout = %q, want %q", stdout.String(), "Wrote "+target+"\n")
	}

	data, err := os.ReadFile(target)

	if err != nil {
		t.Fatalf("read output: %v", err)
	}

	if string(data) != "fake-wav-bytes" {
		t.Fatalf("output = %q", data)
	}

	log := readLog(t, logPath)

	if !containsLine(log, "yt-dlp:--cookies") || !containsLine(log, "yt-dlp:"+cookies) {
		t.Fatalf("expected cookies in yt-dlp args, got %v", log)
	}

	if !containsLine(log, "yt-dlp:https://www.instagram.com/reel/Post42/") {
		t.Fatalf("expected canonical URL in %v", log)
	}

	for _, want := range []string{
		"ffmpeg:-ar",
		"ffmpeg:16000",
		"ffmpeg:-ac",
		"ffmpeg:1",
		"ffmpeg:-vn",
	} {
		if !containsLine(log, want) {
			t.Fatalf("expected %q in ffmpeg args, got %v", want, log)
		}
	}

	if strings.Contains(stdout.String()+stderr.String(), cookies) {
		t.Fatalf("cookies path leaked in output: stdout=%q stderr=%q", stdout.String(), stderr.String())
	}
}

func TestRunFetchPrivateErrorHidesCookiesPathAndLeavesNoPartialFile(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpFailure)
	output := filepath.Join(dir, "private.mp4")
	cookies := filepath.Join(dir, "secret-cookies.txt")
	logPath := filepath.Join(dir, "args.log")

	if err := os.WriteFile(cookies, []byte("# Netscape HTTP Cookie File\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("FAKE_ARG_LOG", logPath)
	t.Setenv("FAKE_YTDLP_WRITE_PARTIAL", "1")
	t.Setenv("FAKE_ERROR_STDERR", "ERROR: This content is private and login required; used cookies @COOKIES@")

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/Private1/",
		"--cookies", cookies,
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	if stdout.String() != "" {
		t.Fatalf("stdout = %q, want empty", stdout.String())
	}

	message := strings.ToLower(stderr.String())

	if !strings.Contains(message, "private") || !strings.Contains(message, "login") {
		t.Fatalf("stderr = %q, expected private/login hint", stderr.String())
	}

	if !strings.Contains(message, "cookies") {
		t.Fatalf("stderr = %q, expected cookies hint", stderr.String())
	}

	if strings.Contains(stderr.String(), cookies) {
		t.Fatalf("stderr leaked cookies path: %q", stderr.String())
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist, got %v", output, err)
	}
}

func TestRunFetchRateLimitError(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpFailure)
	output := filepath.Join(dir, "limited.mp4")

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("FAKE_ERROR_STDERR", "ERROR: HTTP Error 429: Too Many Requests")

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/Limited1/",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	message := strings.ToLower(stderr.String())

	if !strings.Contains(message, "rate limit") || !strings.Contains(message, "429") {
		t.Fatalf("stderr = %q, expected rate-limit hint", stderr.String())
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist, got %v", output, err)
	}
}

func TestRunFetchUsageErrors(t *testing.T) {
	dir := t.TempDir()
	output := filepath.Join(dir, "out.mp4")

	tests := []struct {
		name string
		args []string
		want string
	}{
		{
			name: "missing output",
			args: []string{"fetch", "https://www.instagram.com/reel/Usage1/"},
			want: "missing required option: --output",
		},
		{
			name: "missing URL",
			args: []string{"fetch", "-o", output},
			want: "missing URL",
		},
		{
			name: "unknown option",
			args: []string{"fetch", "--nope", "-o", output, "https://www.instagram.com/reel/Usage1/"},
			want: "unknown option: --nope",
		},
		{
			name: "multiple URLs",
			args: []string{"fetch", "-o", output, "https://www.instagram.com/reel/A/", "https://www.instagram.com/reel/B/"},
			want: "expected a single URL",
		},
		{
			name: "missing output value",
			args: []string{"fetch", "https://www.instagram.com/reel/Usage1/", "-o"},
			want: "-o requires a value",
		},
		{
			name: "empty cookies value",
			args: []string{"fetch", "--cookies=", "-o", output, "https://www.instagram.com/reel/Usage1/"},
			want: "--cookies requires a value",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var stdout, stderr bytes.Buffer

			code := run(test.args, &stdout, &stderr)

			if code != exitUsage {
				t.Fatalf("exit code = %d, want %d (stderr = %q)", code, exitUsage, stderr.String())
			}

			if stdout.String() != "" {
				t.Fatalf("stdout = %q, want empty", stdout.String())
			}

			if !strings.Contains(stderr.String(), test.want) {
				t.Fatalf("stderr = %q, want %q", stderr.String(), test.want)
			}

			if _, err := os.Stat(output); !os.IsNotExist(err) {
				t.Fatalf("expected %s not to be created", output)
			}
		})
	}
}

func TestRunFetchMissingYtDlpShowsOverrideHint(t *testing.T) {
	dir := t.TempDir()
	output := filepath.Join(dir, "out.mp4")
	missing := filepath.Join(dir, "missing-yt-dlp")

	t.Setenv("KALLICHORE_YTDLP_BIN", missing)

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/Missing1/",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	message := stderr.String()

	if !strings.Contains(message, "yt-dlp") || !strings.Contains(message, "KALLICHORE_YTDLP_BIN") {
		t.Fatalf("stderr = %q, expected tool and override hint", message)
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist", output)
	}
}

func TestRunFetchMissingFFmpegShowsOverrideHint(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpSuccess)
	output := filepath.Join(dir, "out.wav")
	missing := filepath.Join(dir, "missing-ffmpeg")

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("KALLICHORE_FFMPEG_BIN", missing)

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/MissingFFmpeg/",
		"--audio-wav",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	message := stderr.String()

	if !strings.Contains(message, "ffmpeg") || !strings.Contains(message, "KALLICHORE_FFMPEG_BIN") {
		t.Fatalf("stderr = %q, expected tool and override hint", message)
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist", output)
	}
}

func TestRunFetchPostProcessingFailureNamesFFmpeg(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	ytDlp := writeFakeTool(t, dir, "fake-yt-dlp", fakeYtDlpSuccess)
	ffmpeg := writeFakeTool(t, dir, "fake-ffmpeg", fakeFFmpegFailure)
	output := filepath.Join(dir, "out.wav")

	t.Setenv("KALLICHORE_YTDLP_BIN", ytDlp)
	t.Setenv("KALLICHORE_FFMPEG_BIN", ffmpeg)

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/PostFail/",
		"--audio-wav",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	message := stderr.String()

	if !strings.Contains(message, "ffmpeg") || !strings.Contains(message, "conversion error") {
		t.Fatalf("stderr = %q, expected ffmpeg failure detail", message)
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist", output)
	}
}

func TestRunFetchUnsupportedURL(t *testing.T) {
	dir := t.TempDir()
	output := filepath.Join(dir, "out.mp4")

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://example.com/reel/NotInstagram/",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	if !strings.Contains(stderr.String(), "unsupported URL") {
		t.Fatalf("stderr = %q", stderr.String())
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist", output)
	}
}

func TestRunFetchFailsWhenYtDlpWritesNothing(t *testing.T) {
	requireUnix(t)

	dir := t.TempDir()
	noop := writeFakeTool(t, dir, "noop-yt-dlp", "#!/bin/sh\nexit 0\n")
	output := filepath.Join(dir, "out.mp4")

	t.Setenv("KALLICHORE_YTDLP_BIN", noop)

	var stdout, stderr bytes.Buffer

	code := run([]string{
		"fetch",
		"https://www.instagram.com/reel/Noop/",
		"-o", output,
	}, &stdout, &stderr)

	if code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	if !strings.Contains(stderr.String(), "did not write a file") {
		t.Fatalf("stderr = %q", stderr.String())
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s not to exist", output)
	}
}
