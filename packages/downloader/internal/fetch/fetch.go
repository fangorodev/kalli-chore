// Package fetch downloads a single Instagram reel to a local file.
//
// It shells out to yt-dlp for the platform download and optionally to ffmpeg
// for 16 kHz mono PCM WAV extraction. Downloads are staged in a temporary
// directory beside the destination and moved into place only after every step
// succeeds, so a failed fetch never leaves a partial destination file behind.
package fetch

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/fangorodev/kalli-chore/packages/downloader/internal/instagram"
)

const (
	// YtDlpBinEnv overrides the yt-dlp executable used for downloading.
	YtDlpBinEnv = "KALLICHORE_YTDLP_BIN"
	// FFmpegBinEnv overrides the ffmpeg executable used for WAV extraction.
	FFmpegBinEnv = "KALLICHORE_FFMPEG_BIN"

	ytDlpTool  = "yt-dlp"
	ffmpegTool = "ffmpeg"
)

// Options controls a single fetch operation.
type Options struct {
	// URL is an Instagram reel, reels, or post URL.
	URL string
	// Output is the destination file or an existing destination directory.
	Output string
	// Cookies is an optional path to a Netscape cookies.txt file.
	Cookies string
	// AudioWAV extracts 16 kHz mono PCM WAV instead of saving raw media.
	AudioWAV bool
	// Getenv resolves tool overrides. Defaults to os.Getenv when nil.
	Getenv func(string) string
}

// Run downloads the requested reel and returns the final output path.
func Run(options Options) (string, error) {
	reel, err := instagram.ParseReel(options.URL)

	if err != nil {
		return "", err
	}

	target, err := resolveDestination(options.Output, reel.ID, options.AudioWAV)

	if err != nil {
		return "", err
	}

	getenv := options.Getenv

	if getenv == nil {
		getenv = os.Getenv
	}

	ytDlp, err := resolveTool(ytDlpTool, YtDlpBinEnv, getenv)

	if err != nil {
		return "", err
	}

	ffmpeg := ""

	if options.AudioWAV {
		ffmpeg, err = resolveTool(ffmpegTool, FFmpegBinEnv, getenv)

		if err != nil {
			return "", err
		}
	}

	return download(reel, target, options.Cookies, options.AudioWAV, ytDlp, ffmpeg)
}

func resolveDestination(output, id string, audioWAV bool) (string, error) {
	extension := ".mp4"

	if audioWAV {
		extension = ".wav"
	}

	info, err := os.Stat(output)

	if err == nil && info.IsDir() {
		return filepath.Join(output, id+extension), nil
	}

	if err != nil && !os.IsNotExist(err) {
		return "", fmt.Errorf("inspect output path %s: %w", output, err)
	}

	if strings.HasSuffix(output, "/") || strings.HasSuffix(output, string(os.PathSeparator)) {
		return "", fmt.Errorf("output directory does not exist: %s", output)
	}

	return output, nil
}

func resolveTool(name, envName string, getenv func(string) string) (string, error) {
	override := strings.TrimSpace(getenv(envName))

	if override != "" {
		resolved, err := exec.LookPath(override)

		if err != nil {
			return "", fmt.Errorf(
				"%s not found at %q (check %s or install %s)",
				name, override, envName, name,
			)
		}

		return resolved, nil
	}

	resolved, err := exec.LookPath(name)

	if err != nil {
		return "", fmt.Errorf(
			"%s not found: install %s or set %s to its path",
			name, name, envName,
		)
	}

	return resolved, nil
}

func download(
	reel instagram.Reel,
	target string,
	cookies string,
	audioWAV bool,
	ytDlp string,
	ffmpeg string,
) (string, error) {
	parent := filepath.Dir(target)
	stage, err := os.MkdirTemp(parent, ".downloader-*")

	if err != nil {
		return "", fmt.Errorf("prepare output %s: %w", target, err)
	}

	defer os.RemoveAll(stage)

	rawPath := filepath.Join(stage, "source.mp4")

	if err := runYtDlp(ytDlp, reel.URL, rawPath, cookies, audioWAV); err != nil {
		return "", err
	}

	if _, err := os.Stat(rawPath); err != nil {
		return "", fmt.Errorf("download failed: %s did not write a file", ytDlpTool)
	}

	stagedPath := rawPath

	if audioWAV {
		wavPath := filepath.Join(stage, "audio.wav")

		if err := runFFmpeg(ffmpeg, rawPath, wavPath, cookies); err != nil {
			return "", err
		}

		if _, err := os.Stat(wavPath); err != nil {
			return "", fmt.Errorf("post-processing failed: %s did not write a file", ffmpegTool)
		}

		stagedPath = wavPath
	}

	if err := os.Rename(stagedPath, target); err != nil {
		return "", fmt.Errorf("write output %s: %w", target, err)
	}

	return target, nil
}

func runYtDlp(binary, reelURL, outputPath, cookies string, audioWAV bool) error {
	format := "best[ext=mp4]/best"

	if audioWAV {
		format = "bestaudio/best"
	}

	args := []string{
		"--no-playlist",
		"--no-progress",
		"-f", format,
		"-o", outputPath,
	}

	if cookies != "" {
		args = append(args, "--cookies", cookies)
	}

	args = append(args, reelURL)

	command := exec.Command(binary, args...)
	var stderr bytes.Buffer
	command.Stdout = io.Discard
	command.Stderr = &stderr

	if err := command.Run(); err != nil {
		return classifyYtDlpError(err, stderr.String(), cookies)
	}

	return nil
}

func runFFmpeg(binary, inputPath, outputPath, cookies string) error {
	args := []string{
		"-y",
		"-hide_banner",
		"-loglevel", "error",
		"-i", inputPath,
		"-vn",
		"-ar", "16000",
		"-ac", "1",
		"-c:a", "pcm_s16le",
		outputPath,
	}

	command := exec.Command(binary, args...)
	var stderr bytes.Buffer
	command.Stdout = io.Discard
	command.Stderr = &stderr

	if err := command.Run(); err != nil {
		detail := summarizeStderr(stderr.String(), cookies, err)

		if detail == "" {
			return fmt.Errorf("post-processing failed: %s could not extract WAV", ffmpegTool)
		}

		return fmt.Errorf("post-processing failed: %s: %s", ffmpegTool, detail)
	}

	return nil
}

func classifyYtDlpError(runErr error, stderr string, cookies string) error {
	lower := strings.ToLower(stderr)

	private := containsAny(lower,
		"private",
		"login required",
		"login_required",
		"sign in",
		"sign-in",
		"cookies",
		"age-restricted",
		"age restricted",
		"authentication",
		"requested content is not available",
	)

	rateLimited := containsAny(lower,
		"rate limit",
		"rate-limit",
		"ratelimit",
		"too many requests",
		"http error 429",
		"429:",
		"429 ",
	)

	unavailable := containsAny(lower,
		"not available",
		"unavailable",
		"removed",
		"expired",
		"no longer available",
		"does not exist",
		"not found",
		"404",
		"unsupported url",
	)

	var summary string

	switch {
	case private && rateLimited:
		summary = "content is private, login-required, or rate-limited; provide a Netscape cookies.txt with --cookies and retry"
	case private:
		summary = "content is private or requires login; provide a Netscape cookies.txt with --cookies"
	case rateLimited:
		summary = "Instagram rate limit reached; wait and retry, or provide a Netscape cookies.txt with --cookies"
	case unavailable:
		summary = "content is unavailable (expired, removed, or unsupported URL)"
	default:
		summary = "download failed"
	}

	detail := summarizeStderr(stderr, cookies, runErr)

	if detail == "" {
		return fmt.Errorf("%s", summary)
	}

	return fmt.Errorf("%s: %s", summary, detail)
}

func summarizeStderr(stderr string, cookies string, runErr error) string {
	sanitized := sanitizeCookiesPath(stderr, cookies)
	lines := strings.Split(strings.ReplaceAll(sanitized, "\r\n", "\n"), "\n")
	last := ""

	for index := len(lines) - 1; index >= 0; index-- {
		line := strings.TrimSpace(lines[index])

		if line != "" {
			last = line
			break
		}
	}

	if last == "" && runErr != nil {
		last = runErr.Error()
	}

	return last
}

func sanitizeCookiesPath(text string, cookies string) string {
	if cookies == "" || text == "" {
		return text
	}

	candidates := []string{cookies}

	if cleaned := filepath.Clean(cookies); cleaned != cookies {
		candidates = append(candidates, cleaned)
	}

	if absolute, err := filepath.Abs(cookies); err == nil && absolute != cookies {
		candidates = append(candidates, absolute)
	}

	for _, candidate := range candidates {
		if candidate != "" {
			text = strings.ReplaceAll(text, candidate, "<cookies>")
		}
	}

	return text
}

func containsAny(haystack string, needles ...string) bool {
	for _, needle := range needles {
		if strings.Contains(haystack, needle) {
			return true
		}
	}

	return false
}
