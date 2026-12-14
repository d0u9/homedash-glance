// Package regular confines deployment reads to regular files without symlinks.
package regular

import (
	"io"
	"io/fs"
	"path"
	"strings"
)

// Tree checks every component before opening a file. Use an os.Root for
// disk-backed trees so concurrent renames cannot escape the configured root.
type Tree struct{ FS fs.FS }

func (t Tree) Open(name string) (fs.File, error) {
	if !fs.ValidPath(name) || strings.Contains(name, "\\") {
		return nil, fs.ErrInvalid
	}
	for p := name; p != "."; p = path.Dir(p) {
		info, err := fs.Lstat(t.FS, p)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return nil, fs.ErrInvalid
		}
	}
	return t.FS.Open(name)
}

func (t Tree) ReadFile(name string) ([]byte, error) {
	f, err := t.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fs.ErrInvalid
	}
	return io.ReadAll(f)
}
