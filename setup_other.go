//go:build !windows

package main

import "errors"

func ytmRunning() bool               { return false }
func findREW() string                { return "" }
func runInstaller(path string) error { return errors.New("only on Windows") }
