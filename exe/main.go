// Suporte Remoto.exe: janela propria que roda o acesso.ps1 publicado (sempre a versao atual), com o
// PowerShell escondido. Faz o mesmo que colar no PowerShell:  irm https://bmsm.uk/s/acesso.ps1 | iex
// O manifesto (winres/) pede administrador ao abrir, entao o script nao abre outra janela.
// Compilar (Windows):  go-winres make  &&  go build -ldflags "-H windowsgui -s -w" -o "Suporte Remoto.exe"
package main

import (
	"bufio"
	"io"
	"os/exec"
	"strings"
	"sync"
	"syscall"

	"github.com/lxn/walk"
	. "github.com/lxn/walk/declarative"
)

const script = "https://bmsm.uk/s/acesso.ps1"

func main() {
	var mw *walk.MainWindow
	var log *walk.TextEdit
	var status *walk.Label
	var fechar *walk.PushButton

	err := MainWindow{
		AssignTo: &mw,
		Title:    "Suporte Remoto",
		Size:     Size{Width: 600, Height: 440},
		MinSize:  Size{Width: 420, Height: 300},
		Layout:   VBox{Margins: Margins{Left: 14, Top: 12, Right: 14, Bottom: 12}},
		Children: []Widget{
			Label{Text: "Liberando o acesso para a manutenção deste computador", Font: Font{PointSize: 12, Bold: true}},
			Label{AssignTo: &status, Text: "Preparando...", Font: Font{PointSize: 10}},
			TextEdit{AssignTo: &log, ReadOnly: true, VScroll: true, Font: Font{Family: "Consolas", PointSize: 9}},
			Composite{Layout: HBox{MarginsZero: true}, Children: []Widget{
				HSpacer{},
				PushButton{AssignTo: &fechar, Text: "Fechar", Enabled: false, MinSize: Size{Width: 100},
					OnClicked: func() { mw.Close() }},
			}},
		},
	}.Create()
	if err != nil {
		walk.MsgBox(nil, "Suporte Remoto", "Não consegui abrir a janela: "+err.Error(), walk.MsgBoxIconError)
		return
	}
	if ico, err := walk.NewIconFromResource("APP"); err == nil {
		mw.SetIcon(ico)
	}

	cmd := exec.Command("powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
		"[Console]::OutputEncoding = [Text.Encoding]::UTF8; "+
			"[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; "+
			"irm "+script+" | iex")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW

	var mu sync.Mutex
	terminou := false
	mw.Closing().Attach(func(cancelar *bool, _ walk.CloseReason) {
		mu.Lock()
		defer mu.Unlock()
		if !terminou && cmd.Process != nil {
			cmd.Process.Kill()
		}
	})

	go func() {
		ui := func(f func()) { mw.Synchronize(f) }
		linha := func(t string) { ui(func() { log.AppendText(t + "\r\n") }) }

		pr, pw := io.Pipe()
		cmd.Stdout, cmd.Stderr = pw, pw
		if err := cmd.Start(); err != nil {
			ui(func() {
				status.SetText("Não consegui iniciar o PowerShell: " + err.Error())
				fechar.SetEnabled(true)
			})
			return
		}
		ui(func() { status.SetText("Baixando as instruções...") })
		go func() { cmd.Wait(); pw.Close() }()

		pronto := false
		sc := bufio.NewScanner(pr)
		for sc.Scan() {
			t := strings.TrimRight(sc.Text(), " \r")
			if strings.HasPrefix(t, "=====") {
				p := strings.TrimSpace(strings.Trim(t, "= "))
				if strings.Contains(p, "PRONTO") {
					pronto = true
				} else if p != "" {
					ui(func() { status.SetText(p) })
				}
			}
			linha(t)
		}

		mu.Lock()
		terminou = true
		mu.Unlock()
		ok := pronto && cmd.ProcessState != nil && cmd.ProcessState.Success()
		ui(func() {
			if ok {
				status.SetText("✔ Pronto! Acesso liberado. Pode fechar esta janela.")
			} else {
				status.SetText("✖ Algo deu errado. Tire um print desta janela e mande para o suporte.")
			}
			fechar.SetEnabled(true)
		})
	}()

	mw.Run()
}
