export default function SportFormSteps({steps,current}:{steps:readonly string[];current:number}){
 return <ol className="usd-sport-steps" aria-label="Шаги формы">
  {steps.map((label,index)=><li key={label} aria-current={index===current?'step':undefined} data-done={index<current||undefined}>
   <span aria-hidden="true">{index<current?'✓':index+1}</span><strong>{label}</strong>
  </li>)}
 </ol>;
}
