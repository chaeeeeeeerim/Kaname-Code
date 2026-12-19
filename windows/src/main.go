package main

import (
	"embed"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed all:web
var webFS embed.FS

const (
	appName       = "Kaname Code"
	appVersion    = "1.2.2"
	healthToken   = "kaname-code-windows"
	preferredPort = 18765
)

var lastPing atomic.Int64
var sawPing atomic.Bool

func dataDir() string {
	if runtime.GOOS == "windows" {
		if d := os.Getenv("LOCALAPPDATA"); d != "" {
			return filepath.Join(d, "KanameCode")
		}
		if home, err := os.UserHomeDir(); err == nil {
			return filepath.Join(home, "AppData", "Local", "KanameCode")
		}
	}
	if d := os.Getenv("XDG_DATA_HOME"); d != "" {
		return filepath.Join(d, "kaname-code")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".local", "share", "kaname-code")
}

func setupLog() {
	dir := dataDir()
	_ = os.MkdirAll(dir, 0o755)
	if f, err := os.OpenFile(filepath.Join(dir, "kaname.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		log.SetOutput(io.MultiWriter(os.Stderr, f))
	}
}

var mimeTypes = map[string]string{
	".html": "text/html; charset=utf-8",
	".js":   "text/javascript; charset=utf-8",
	".mjs":  "text/javascript; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".wasm": "application/wasm",
	".webp": "image/webp",
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".svg":  "image/svg+xml",
	".ico":  "image/x-icon",
	".txt":  "text/plain; charset=utf-8",
	".md":   "text/markdown; charset=utf-8",
}

const heartbeatScript = `<script>(function(){function p(){if(!window.fetch)return;fetch('/__kaname_ping',{cache:'no-store'}).catch(function(){});}p();setInterval(p,5000);})();</script>`

// faviconName acha o ícone (icon-<hash>.webp) embutido no bundle.
func faviconName(sub fs.FS) string {
	entries, err := fs.ReadDir(sub, ".")
	if err == nil {
		for _, e := range entries {
			if strings.HasPrefix(e.Name(), "icon-") && strings.HasSuffix(e.Name(), ".webp") {
				return e.Name()
			}
		}
	}
	return "icon.webp"
}

func handler() http.Handler {
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Cross-Origin-Embedder-Policy", "require-corp")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		h.Set("X-Content-Type-Options", "nosniff")

		switch r.URL.Path {
		case "/__kaname_health":
			h.Set("Content-Type", "text/plain; charset=utf-8")
			fmt.Fprintf(w, "%s %s", healthToken, appVersion)
			return
		case "/__kaname_ping":
			sawPing.Store(true)
			lastPing.Store(time.Now().Unix())
			h.Set("Content-Type", "text/plain")
			fmt.Fprint(w, "ok")
			return
		}

		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "" || name == "." {
			name = "index.html"
		}
		data, err := fs.ReadFile(sub, name)
		if err != nil {
			// SPA fallback for extensionless paths; real missing files 404.
			if path.Ext(name) == "" {
				name = "index.html"
				data, err = fs.ReadFile(sub, name)
			}
			if err != nil {
				http.NotFound(w, r)
				return
			}
		}
		ext := strings.ToLower(path.Ext(name))
		ct := mimeTypes[ext]
		if ct == "" {
			ct = mime.TypeByExtension(ext)
		}
		if ct == "" {
			ct = "application/octet-stream"
		}
		h.Set("Content-Type", ct)
		h.Set("Cache-Control", "no-cache")
		if name == "index.html" {
			html := strings.Replace(string(data), `href="data:,"`, `href="./`+faviconName(sub)+`"`, 1)
			html = strings.Replace(html, "</body>", heartbeatScript+"</body>", 1)
			data = []byte(html)
		}
		h.Set("Content-Length", fmt.Sprint(len(data)))
		if r.Method == http.MethodHead {
			return
		}
		_, _ = w.Write(data)
	})
}

func alreadyRunning(port int) bool {
	client := &http.Client{Timeout: 700 * time.Millisecond}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/__kaname_health", port))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 128))
	return strings.HasPrefix(string(body), healthToken)
}

func openApp(url string) {
	if runtime.GOOS == "windows" {
		candidates := []string{}
		for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			if base := os.Getenv(env); base != "" {
				candidates = append(candidates, filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe"))
			}
		}
		for _, edge := range candidates {
			if _, err := os.Stat(edge); err == nil {
				profile := filepath.Join(dataDir(), "EdgeProfile")
				_ = os.MkdirAll(profile, 0o755)
				cmd := exec.Command(edge,
					"--app="+url,
					"--user-data-dir="+profile,
					"--no-first-run",
					"--no-default-browser-check",
					"--window-size=1280,860",
				)
				if err := cmd.Start(); err == nil {
					log.Printf("janela aberta no Edge (modo app), perfil em %s", profile)
					return
				} else {
					log.Printf("falha ao abrir o Edge: %v", err)
				}
				break
			}
		}
		// Fallback: navegador padrão.
		cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
		if err := cmd.Start(); err != nil {
			log.Printf("falha ao abrir o navegador padrão: %v (abra manualmente: %s)", err, url)
		}
		return
	}
	if runtime.GOOS == "darwin" {
		_ = exec.Command("open", url).Start()
		return
	}
	_ = exec.Command("xdg-open", url).Start()
}

func main() {
	noOpen := flag.Bool("no-open", false, "não abrir a janela (só servir)")
	portFlag := flag.Int("port", preferredPort, "porta local preferida")
	flag.Parse()

	setupLog()
	log.Printf("%s %s iniciando", appName, appVersion)

	port := *portFlag
	url := fmt.Sprintf("http://127.0.0.1:%d/", port)

	if alreadyRunning(port) {
		log.Printf("já existe uma instância rodando em %s; abrindo a janela nela", url)
		if !*noOpen {
			openApp(url)
		} else {
			fmt.Println(url)
		}
		return
	}

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		// Porta ocupada por outro programa: usa uma livre (a origem muda,
		// então os dados locais dessa sessão ficam separados).
		log.Printf("porta %d ocupada (%v); usando porta livre", port, err)
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			log.Fatalf("não consegui abrir o servidor local: %v", err)
		}
		port = ln.Addr().(*net.TCPAddr).Port
		url = fmt.Sprintf("http://127.0.0.1:%d/", port)
	}

	server := &http.Server{Handler: handler()}
	go func() {
		if err := server.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("servidor encerrou: %v", err)
		}
	}()

	log.Printf("servindo em %s", url)
	fmt.Println(url)
	if !*noOpen {
		openApp(url)
	}

	// Encerra sozinho quando a janela fecha: a página manda ping a cada 5s;
	// depois do primeiro ping, 30s de silêncio = janela fechada.
	// Se nenhum ping chegar em 10 minutos (ex.: navegador não abriu), encerra.
	start := time.Now()
	for {
		time.Sleep(2 * time.Second)
		if sawPing.Load() {
			if time.Since(time.Unix(lastPing.Load(), 0)) > 30*time.Second {
				log.Printf("janela fechada; encerrando")
				break
			}
		} else if time.Since(start) > 10*time.Minute {
			log.Printf("nenhuma janela conectou; encerrando")
			break
		}
	}
	_ = server.Close()
}
