//go:build !js

package main

import (
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// serve compiles the auctions to WebAssembly in a temporary folder and serves the
// page from this computer. Go's own wasm_exec.js, which starts the program in the
// browser, comes from the Go installation so that the two always match.
func serve(args []string) error {
	flags := flag.NewFlagSet("serve", flag.ExitOnError)
	port := flags.Int("port", 8000, "port to listen on")
	flags.Parse(args)

	if _, err := os.Stat("index.html"); err != nil {
		return fmt.Errorf("run this inside the auction-bidders folder")
	}
	root, err := exec.Command("go", "env", "GOROOT").Output()
	if err != nil {
		return fmt.Errorf("finding Go: %w", err)
	}
	support := filepath.Join(strings.TrimSpace(string(root)), "lib", "wasm", "wasm_exec.js")
	if _, err := os.Stat(support); err != nil {
		return fmt.Errorf("Go 1.24 or newer is needed: %w", err)
	}
	dir, err := os.MkdirTemp("", "auction-bidders-")
	if err != nil {
		return err
	}
	program := filepath.Join(dir, "auction.wasm")
	build := exec.Command("go", "build", "-trimpath", "-ldflags=-s -w", "-o", program, ".")
	build.Env = append(os.Environ(), "GOOS=js", "GOARCH=wasm")
	build.Stderr = os.Stderr
	if err := build.Run(); err != nil {
		return fmt.Errorf("building the page: %w", err)
	}
	// Read it into memory so that no temporary file is left when the server is stopped.
	wasm, err := os.ReadFile(program)
	os.RemoveAll(dir)
	if err != nil {
		return err
	}

	mux := http.NewServeMux()
	file := func(path, name string) {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, name)
		})
	}
	file("/{$}", "index.html")
	file("/wasm_exec.js", support)
	mux.HandleFunc("GET /auction.wasm", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/wasm")
		w.Header().Set("Cache-Control", "no-cache")
		w.Write(wasm)
	})
	address := fmt.Sprintf("localhost:%d", *port)
	fmt.Printf("Open http://%s in your browser. Press Ctrl+C to stop.\n", address)
	return http.ListenAndServe(address, mux)
}
