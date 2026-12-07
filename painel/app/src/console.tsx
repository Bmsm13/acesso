import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

// Console do rodape: tudo que o painel faz vira uma linha aqui (no lugar de notificacao).
export type Linha = { hora: string; tipo: 'ok' | 'erro' | 'info'; texto: string };

type Ctx = {
  linhas: Linha[];
  log: (texto: string, tipo?: Linha['tipo']) => void;
  copiar: (texto: string) => void;
};

const Contexto = createContext<Ctx>(null!);

export function ConsoleProvider({ children }: { children: ReactNode }) {
  const [linhas, setLinhas] = useState<Linha[]>([
    { hora: new Date().toLocaleTimeString('pt-BR'), tipo: 'info', texto: 'painel iniciado' },
  ]);
  const log = useCallback((texto: string, tipo: Linha['tipo'] = 'ok') => {
    setLinhas(l => [...l.slice(-199), { hora: new Date().toLocaleTimeString('pt-BR'), tipo, texto }]);
  }, []);
  const copiar = useCallback(
    (texto: string) => {
      navigator.clipboard.writeText(texto).then(
        () => log(`copiado: ${texto}`, 'info'),
        () => log('nao consegui copiar', 'erro'),
      );
    },
    [log],
  );
  return <Contexto.Provider value={{ linhas, log, copiar }}>{children}</Contexto.Provider>;
}

export const useConsole = () => useContext(Contexto);

// Roda uma acao e manda o resultado (ou o erro) para o console
export function useAcao() {
  const { log } = useConsole();
  return useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: (r: T) => string): Promise<T | undefined> => {
      try {
        const r = await fn();
        const m = okMsg ? okMsg(r) : (r as { msg?: string })?.msg;
        if (m) log(m);
        return r;
      } catch (e) {
        log((e as Error).message, 'erro');
        return undefined;
      }
    },
    [log],
  );
}
