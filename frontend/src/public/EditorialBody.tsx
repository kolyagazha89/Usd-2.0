import ArticleBody from '../garage-journal/ArticleBody';
import type {ArticleBlock} from '../garage-journal/journal-api';

export default function EditorialBody({blocks,body,privatePreview=false,articleFormat}:{blocks?:ArticleBlock[]|null;body?:string;privatePreview?:boolean;articleFormat?:2}){
 if(Array.isArray(blocks))return <ArticleBody blocks={blocks} privatePreview={privatePreview} headingLevel={2} articleFormat={articleFormat}/>;
 return <div className="p-prose">{String(body??'').split(/\n{2,}/).filter(Boolean).map((text,index)=><p key={index}>{text}</p>)}</div>;
}
