import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

type BotaoProps = ButtonHTMLAttributes<HTMLButtonElement> & { tipo?: 'pri' | 'perigo' | 'normal'; mini?: boolean };

export function Botao({ tipo = 'normal', mini, className = '', ...p }: BotaoProps) {
  return <button {...p} className={`btn ${tipo} ${mini ? 'mini' : ''} ${className}`} />;
}

export function Campo({ rotulo, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string }) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <input spellCheck={false} {...p} />
    </label>
  );
}

export function Area({ rotulo, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { rotulo: string }) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <textarea {...p} />
    </label>
  );
}

export function Secao({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="secao">
      <header>
        <h2>{titulo}</h2>
        {extra}
      </header>
      {children}
    </section>
  );
}

export function Cabecalho({ comando, descricao, children }: { comando: string; descricao: string; children?: ReactNode }) {
  return (
    <header className="cabecalho">
      <div>
        <h1>
          <span className="prompt">$</span> {comando}
        </h1>
        <p># {descricao}</p>
      </div>
      <div className="cab-acoes">{children}</div>
    </header>
  );
}

export function Estado({ on, texto }: { on: boolean | 'alerta'; texto?: string }) {
  const cls = on === 'alerta' ? 'alerta' : on ? 'on' : 'off';
  return <span className={`estado ${cls}`}>{texto ?? (on ? 'online' : 'offline')}</span>;
}

export function Modal({ titulo, aberto, fechar, children }: { titulo: string; aberto: boolean; fechar: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aberto, fechar]);
  if (!aberto) return null;
  return (
    <div className="modal-fundo" onMouseDown={fechar}>
      <div className="modal" onMouseDown={e => e.stopPropagation()} role="dialog" aria-label={titulo}>
        <header>
          <h2>{titulo}</h2>
          <button className="fechar" onClick={fechar} aria-label="Fechar">esc</button>
        </header>
        {children}
      </div>
    </div>
  );
}

// Confirmacao propria (no lugar do confirm() do navegador). Enter confirma, Esc cancela.
export function Confirmar({ aberto, titulo, texto, botao = 'confirmar', perigo = true, sim, nao }: {
  aberto: boolean; titulo: string; texto: ReactNode; botao?: string; perigo?: boolean; sim: () => void; nao: () => void;
}) {
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); sim(); } };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aberto, sim]);
  return (
    <Modal titulo={titulo} aberto={aberto} fechar={nao}>
      <div className="confirmar">
        <div>{texto}</div>
        <div className="acoes">
          <Botao onClick={nao}>cancelar</Botao>
          <Botao tipo={perigo ? 'perigo' : 'pri'} autoFocus onClick={sim}>{botao}</Botao>
        </div>
      </div>
    </Modal>
  );
}

// Lista de avisos (ambar). So informa.
export function Alertas({ lista }: { lista: string[] }) {
  return (
    <ul className="alertas">
      {lista.map(a => <li key={a}>{a}</li>)}
    </ul>
  );
}

// Chave liga/desliga (o mesmo padrao em todo o painel, no lugar de caixinha de marcar)
export function Interruptor({ ligado, mudar, children, disabled, className = '' }: {
  ligado: boolean; mudar: (v: boolean) => void; children?: ReactNode; disabled?: boolean; className?: string;
}) {
  return (
    <label className={`interruptor ${disabled ? 'desligado' : ''} ${className}`}>
      <button type="button" className={`chave ${ligado ? 'ligada' : ''}`} role="switch" aria-checked={ligado} disabled={disabled}
        onClick={() => mudar(!ligado)}><span /></button>
      {children && <span>{children}</span>}
    </label>
  );
}
