import { useConsole } from '../console';
import { Cabecalho, Secao } from '../ui';

// [nome, comando, onde colar]: PS = no PowerShell; Win+R = na caixa Executar (tecla Windows + R), sem abrir o PowerShell.
// Win+R funciona tambem no Windows 11 com o Controle Inteligente de Aplicativos ligado (que bloqueia .exe e .bat baixados).
const COMANDOS: [string, string, 'PS' | 'Win+R'][] = [
  ['acesso remoto (Windows + R)', 'powershell -ep bypass -c "irm bmsm.uk/s/acesso.ps1|iex"', 'Win+R'],
  ['kit de manutenção (Windows + R)', 'powershell -ep bypass -c "irm bmsm.uk/s/kit.ps1|iex"', 'Win+R'],
  ['kit de manutenção', 'irm bmsm.uk/s/kit.ps1 | iex', 'PS'],
  ['só o acesso remoto', 'irm bmsm.uk/s/acesso.ps1 | iex', 'PS'],
  ['acesso com dois cliques', 'https://bmsm.uk/s/acesso.exe', 'PS'],
  ['remover o acesso', 'irm bmsm.uk/s/remover.ps1 | iex', 'PS'],
];

export default function Ferramentas() {
  const { copiar } = useConsole();
  return (
    <>
      <Cabecalho comando="comandos" descricao="o que mandar para o cliente colar no PowerShell ou no Windows + R" />
      <Secao titulo="comandos para o cliente">
        <p className="ajuda">Clique para copiar. <b>Win+R</b>: o cliente aperta Windows + R, cola e dá Enter (o mais fácil, e funciona no Windows 11 com bloqueio). <b>PS</b>: colar no PowerShell.</p>
        <div className="comandos">
          {COMANDOS.map(([nome, cmd, onde]) => (
            <button key={cmd} className="cmd" onClick={() => copiar(cmd)}>
              <span className="mudo">{nome}</span>
              <code><span className="prompt">{onde}&gt;</span> {cmd}</code>
              <span className="copiar">copiar</span>
            </button>
          ))}
        </div>
      </Secao>
    </>
  );
}
