// acesso.exe: roda o acesso.ps1 publicado (sempre a versao atual).
// Faz exatamente o mesmo que colar no PowerShell:  irm https://bmsm.uk/s/acesso.ps1 | iex
package main

import (
	"fmt"
	"os"
	"os/exec"
)

func main() {
	fmt.Println("Acesso remoto para manutencao")
	fmt.Println("Baixando e executando: https://bmsm.uk/s/acesso.ps1")
	fmt.Println()
	cmd := exec.Command("powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
		"[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; irm https://bmsm.uk/s/acesso.ps1 | iex")
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		fmt.Println("\nERRO:", err)
		fmt.Println("Tire um print desta janela e mande. Pressione Enter para fechar.")
		fmt.Scanln()
		os.Exit(1)
	}
}
