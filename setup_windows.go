//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func ytmRunning() bool {
	out, err := hidden(exec.Command("tasklist", "/FI", "IMAGENAME eq YouTube Music.exe", "/NH")).Output()
	return err == nil && strings.Contains(string(out), "YouTube Music.exe")
}

func findREW() string {
	for _, p := range []string{
		filepath.Join(os.Getenv("ProgramFiles"), "REW", "roomeqwizard.exe"),
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "REW", "roomeqwizard.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "REW", "roomeqwizard.exe"),
	} {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return ""
}

// runInstaller starts an installer; it shows its own UI and UAC prompt.
func runInstaller(path string) error {
	return exec.Command("cmd", "/c", "start", "", path).Start()
}
