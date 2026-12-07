import { useConsole } from '../console';
import { Cabecalho, Secao } from '../ui';

const COMANDOS: [string, string][] = [
  ['kit de manutenção', 'irm bmsm.uk/s/kit.ps1 | iex'],
  ['só o acesso remoto', 'irm bmsm.uk/s/acesso.ps1 | iex'],
  ['acesso com dois cliques', 'https://bmsm.uk/s/acesso.exe'],
  ['remover o acesso', 'irm bmsm.uk/s/remover.ps1 | iex'],
];

export default function Ferramentas() {
  const { copiar } = useConsole();
  return (
    <>
      <Cabecalho comando="comandos" descricao="o que mandar para o cliente colar no PowerShell" />
      <Secao titulo="comandos para o cliente">
        <p className="ajuda">Clique para copiar e mande ao cliente colar no PowerShell.</p>
        <div className="comandos">
          {COMANDOS.map(([nome, cmd]) => (
            <button key={cmd} className="cmd" onClick={() => copiar(cmd)}>
              <span className="mudo">{nome}</span>
              <code><span className="prompt">PS&gt;</span> {cmd}</code>
              <span className="copiar">copiar</span>
            </button>
          ))}
        </div>
      </Secao>
    </>
  );
}
