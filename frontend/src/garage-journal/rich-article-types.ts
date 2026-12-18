import type {ArticleBlock} from './journal-api';

export type RichRun={text:string;bold?:true;italic?:true;href?:string};
export type RichArticleBlock=ArticleBlock & Partial<{
 runs:RichRun[];level:2|3;ordered:true;itemRuns:RichRun[][];
 galleryId:string;variant:'divider';
}>;
export type RichArticleDocument={format:2;blocks:RichArticleBlock[]};
