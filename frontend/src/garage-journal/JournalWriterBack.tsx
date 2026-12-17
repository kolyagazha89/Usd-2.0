import {ArrowLeft} from 'lucide-react';

export default function JournalWriterBack({close,disabled}:{close:()=>void;disabled?:boolean}){
 return <button type="button" className="journal-writer-plain journal-writer-back secondary-button" onClick={close} disabled={disabled}
  aria-label="К списку статей" title="К списку статей"><ArrowLeft size={20} aria-hidden="true"/></button>;
}
