import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { useConsole } from './console';
import Clientes from './paginas/Clientes';
import Config from './paginas/Config';
import Ferramentas from './paginas/Ferramentas';
import MenuKit from './paginas/MenuKit';
import Scripts from './paginas/Scripts';

type Pagina = { id: string; nome: string; grupo: string; Comp: ComponentType<{ aoContar: (on: number, tot: number) => void }> };

// Tela nova = uma linha aqui. A tecla e a posicao (1, 2, 3...).
const PAGINAS: Pagina[] = [
  { id: 'clientes', nome: 'clientes', grupo: 'acesso', Comp: Clientes },
  { id: 'menu', nome: 'menu do kit', grupo: 'kit', Comp: MenuKit },
  { id: 'scripts', nome: 'scripts', grupo: 'kit', Comp: Scripts },
  { id: 'comandos', nome: 'comandos', grupo: 'kit', Comp: Ferramentas },
  { id: 'config', nome: 'config', grupo: 'sistema', Comp: Config },
];

const doHash = () => {
  const id = location.hash.slice(1).split('/')[0];
  return PAGINAS.some(p => p.id === id) ? id : PAGINAS[0].id;
};

export default function App() {
  const [pag, setPag] = useState(doHash);
  const [cont, setCont] = useState<{ on: number; tot: number } | null>(null);
  const [hora, setHora] = useState(() => new Date());
  const [consoleAberto, setConsoleAberto] = useState(true);
  const aoContar = useCallback((on: number, tot: number) => setCont({ on, tot }), []);

  useEffect(() => {
    const h = () => setPag(doHash());
    window.addEventListener('hashchange', h);
    const t = setInterval(() => setHora(new Date()), 1000);
    return () => { window.removeEventListener('hashchange', h); clearInterval(t); };
  }, []);

  // 1..9 trocam de tela; ` abre e fecha o console
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea') || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= PAGINAS.length) location.hash = PAGINAS[n - 1].id;
      if (e.key === '`') setConsoleAberto(a => !a);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const atual = PAGINAS.find(p => p.id === pag)!;
  const grupos = [...new Set(PAGINAS.map(p => p.grupo))];

  return (
    <div className="app">
      <header className="topo">
        <span><b className="verde">bmsm@kit</b>:<span className="azul">~/{atual.id}</span>$</span>
        <span className="topo-dir">
          {cont && <span>clientes <b className={cont.on ? 'verde' : ''}>{cont.on}</b>/{cont.tot} online</span>}
          <span className="mudo">127.0.0.1:8790</span>
          <span>{hora.toLocaleTimeString('pt-BR')}</span>
        </span>
      </header>

      <nav className="lateral">
        {grupos.map(g => (
          <div key={g} className="grupo">
            <div className="grupo-nome">{g}</div>
            {PAGINAS.filter(p => p.grupo === g).map(p => (
              <a key={p.id} href={`#${p.id}`} className={p.id === pag ? 'ativo' : ''}>
                <span className="tecla">{PAGINAS.indexOf(p) + 1}</span>{p.nome}
              </a>
            ))}
          </div>
        ))}
        <div className="atalhos">
          <div><kbd>1</kbd>-<kbd>{PAGINAS.length}</kbd> telas</div>
          <div><kbd>/</kbd> buscar</div>
          <div><kbd>`</kbd> console</div>
          <div><kbd>esc</kbd> fechar</div>
        </div>
      </nav>

      <main className="conteudo">
        {/* Clientes fica montado para manter o contador do topo vivo */}
        <div className="pagina" hidden={pag !== 'clientes'}><Clientes aoContar={aoContar} /></div>
        {pag !== 'clientes' && <div className="pagina"><atual.Comp aoContar={aoContar} /></div>}
      </main>

      <Console aberto={consoleAberto} alternar={() => setConsoleAberto(a => !a)} />
    </div>
  );
}

function Console({ aberto, alternar }: { aberto: boolean; alternar: () => void }) {
  const { linhas } = useConsole();
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [linhas, aberto]);
  const ultima = linhas[linhas.length - 1];
  return (
    <footer className={`console ${aberto ? 'aberto' : ''}`}>
      <button className="console-barra" onClick={alternar}>
        <span>console <span className="mudo">[`]</span></span>
        {!aberto && ultima && <span className={`ultima ${ultima.tipo}`}>{ultima.texto}</span>}
      </button>
      {aberto && (
        <div className="console-corpo">
          {linhas.map((l, i) => (
            <div key={i} className={`linha ${l.tipo}`}>
              <span className="mudo">{l.hora}</span>
              <span className="tipo">{l.tipo === 'erro' ? 'ERR' : l.tipo === 'ok' ? ' OK' : 'INF'}</span>
              <span>{l.texto}</span>
            </div>
          ))}
          <div ref={fim} />
        </div>
      )}
    </footer>
  );
}
