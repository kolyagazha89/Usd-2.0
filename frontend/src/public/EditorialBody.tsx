import ArticleBody from '../garage-journal/ArticleBody';
import type {ArticleBlock} from '../garage-journal/journal-api';

export default function EditorialBody({blocks,body,privatePreview=false}:{blocks?:ArticleBlock[]|null;body?:string;privatePreview?:boolean}){
 if(Array.isArray(blocks))return <ArticleBody blocks={blocks} privatePreview={privatePreview}/>;
 return <div className="p-prose">{String(body??'').split(/\n{2,}/).filter(Boolean).map((text,index)=><p key={index}>{text}</p>)}</div>;
}
