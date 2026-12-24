import type {ReactNode} from 'react';
import ArticleBody from './ArticleBody';
import type {RichArticleBlock} from './rich-article-types';
import './journal-story.css';

/** One reading surface for participants previewing their article and for readers. */
export default function JournalStory({title,blocks,body,byline,privatePreview=false,articleFormat}:{
 title:string;blocks?:RichArticleBlock[]|null;articleFormat?:2;body?:string;byline?:ReactNode;privatePreview?:boolean;
}){
 const Title=privatePreview?'h3':'h1';
 return <article className="garage-story">
  <Title className="garage-story-title">{title}</Title>
  {byline}
  <ArticleBody blocks={blocks} body={body} privatePreview={privatePreview} articleFormat={articleFormat} headingLevel={privatePreview?4:2}/>
 </article>;
}
