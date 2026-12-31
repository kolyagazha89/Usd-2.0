import type {RulesSnapshot as Snapshot} from './model';
/** Text-only bounded projection of the actual frozen stage rulebook. No
 * HTML insertion, URL fetching, third-party links or fallback to another country. */
export default function NationalRulesSnapshot({document}:{document:Snapshot}){
 return <details className="national-rulebook"><summary>Регламент выбранного этапа · редакция {document.revisionId}</summary>
 <div>{document.blocks.map((block,index)=>block.kind==='heading'?<h4 key={index}>{block.text}</h4>:block.kind==='table'?<div className="national-rulebook-table" key={index}><table><tbody>{block.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>:<p key={index}>{block.kind==='list-item'?'• ':''}{block.text}</p>)}</div></details>
}
