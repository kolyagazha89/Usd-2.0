import {russianStageWhere} from '../common/sporting-scope';
import {studioPublicOwnerIds} from './studio-public-owner';
import {publicationVersion as studioPublicationVersion} from '../participants/publication-consent';
import {newsPhotoReferences,readNewsBlocks} from './news-article';
import {effectiveFeatures,featureControlsFromNavigation,patchFeatureControls,type FeatureControls} from './feature-controls';
import {commercialModePresent,customerStorefrontPaused,parseMarketStorefront,readMarketStorefront,pickupStageStatus,storefrontDefaults,type MarketStorefront} from '../market/market-storefront-policy';
import {commercialStorefrontNavigationOpen} from '../market/market-commercial-launch-authority';
import {readStudioProfile} from './studio-profile';
import {retainStudioArticlesInPartnerPatch} from './studio-admin-article-floor';
import {fromStudioApplication,isStudioPlacement,publicPartnerCard,retainStudioOwnerVisibilityInPartnerPatch,studioPlacement} from './studio-placement';
import {isWikiCmsRow,readWikiEditorial,visibleWikiArticle} from './wiki-editorial';
import {ordinaryCmsNews,mergeDelegatedCmsNews,delegatedFeaturePatch} from './wiki-cms-authority';
import {marketSandboxEnabled} from '../market/market-sandbox-policy';
import {planBrandMerge, assertMergedCatalogAliasesPreserved, type MergeInput} from './component-brand-merge';
import {catalogRevision, lockSiteSettings} from './catalog-concurrency';
import {siteContentRevision} from './site-content-concurrency';
import { BadRequestException, ConflictException, HttpException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { rewriteLegacyPublicMediaUrls } from './legacy-media-url';
import { readPartnerImageLayout } from './partner-image-layout';
import { missingLegalDocumentKeys, LEGAL_DOCUMENT_LABELS } from './legal-publication-readiness';
import { assertBundledVehicleDirectoryLinks } from './vehicle-overrides-validation';
import {effectiveStudioRows,studioAuthoritySnapshot} from './studio-source';
import {studioMetadataOnly} from './studio-public-portfolio';
import {asStudioObject} from './studio-photo-registry';
import {Prisma} from '../generated/prisma/client';

export type SiteSettingsShape = {
  branding:{siteName:string;logoUrl:string|null;splashLogoUrl:string|null;mobileLogoUrl:string|null;faviconUrl:string|null;organizationName:string;placeholders?:{participant:string|null;car:string|null;stage:string|null}};
  homepage:{blocks:Array<{id:string;enabled:boolean;title?:string|null}>;heroTitle:string;heroSubtitle:string;heroKicker?:string;heroStageLabel?:string;heroStageTagline?:string;heroPulseHint?:string;heroWatchLabel?:string;heroPrimaryButtonLabel?:string;heroCalendarButtonLabel?:string;heroTopics?:string[];copy?:Record<string,string>;communityTitle?:string;communitySubtitle?:string;communityButtonLabel?:string;documentsDescription?:string;documentsButtonLabel?:string;teamsEmptyTitle?:string;teamsEmptyDescription?:string;valuesTitle?:string;valuesSubtitle?:string;valuesCards?:Array<{id:string;heading:string;subtitle:string;description:string;path:string;enabled:boolean}>;showNextStage:boolean;showLatestResults:boolean;showRecords:boolean;showParticipants:boolean;showLiveStream:boolean;showLiveResults:boolean};
  stream:{enabled:boolean;provider:'YOUTUBE'|'VK'|'RUTUBE'|'CUSTOM';url:string;embedUrl:string;title:string;autoShowOnStageDay:boolean;showChat:boolean};
  liveResults:{enabled:boolean;stageId:string|null;refreshSeconds:number;showOnlyPublished:boolean};
  navigation:{items:Array<{id:string;label:string;path:string;enabled:boolean;sortOrder:number}>};
  market:MarketStorefront;
  featureControls?:FeatureControls;
  contacts:Record<string,string>;social:Record<string,string>;seo:Record<string,string>;legal:Record<string,any>;footer:Record<string,string>;registration:Record<string,unknown>;catalogs:Record<string,unknown>;partners:Array<Record<string,unknown>>;news:Array<Record<string,unknown>>;updatedAt?:string;
};

const DEFAULTS:SiteSettingsShape={
  market:storefrontDefaults,
  branding:{siteName:'USD',logoUrl:null,splashLogoUrl:null,mobileLogoUrl:null,faviconUrl:null,organizationName:'USD Russia',placeholders:{participant:null,car:null,stage:null}},
  homepage:{blocks:[
    {id:'hero',enabled:true,title:null},{id:'next-stage',enabled:true,title:'Ближайший этап'},{id:'values',enabled:true,title:'Почему USD'},
    {id:'live-stream',enabled:true,title:'Прямая трансляция'},{id:'live-results',enabled:true,title:'Результаты LIVE'},
    {id:'latest-results',enabled:true,title:'Последние результаты'},{id:'records',enabled:true,title:'Рекорды'},{id:'teams',enabled:true,title:'Сообщество USD'},
    {id:'participants',enabled:false,title:'Участники'},{id:'partners',enabled:true,title:'Партнёры чемпионата'},{id:'news',enabled:true,title:'Новости USD'},{id:'community',enabled:true,title:'Сообщество'},{id:'documents',enabled:true,title:'Документы'}],
    heroTitle:'USD',heroSubtitle:'Официальный чемпионат по автозвуку',
    heroKicker:'USD / ЧЕМПИОНАТ ПО АВТОЗВУКУ',
    heroStageLabel:'ULTIMATE SOUND DESTRUCTION',heroStageTagline:'СИЛА ЗВУКА',heroPulseHint:'Нажми на эмблему — запусти импульс',
    heroWatchLabel:'Что такое USD',heroPrimaryButtonLabel:'Ближайший этап',heroCalendarButtonLabel:'Календарь этапов',
    heroTopics:['СОРЕВНОВАНИЯ','РЕКОРДЫ','СООБЩЕСТВО','РАЗВИТИЕ','АВТОЗВУК'],
    communityTitle:'СТАНЬ ЧАСТЬЮ\nСООБЩЕСТВА USD',
    communitySubtitle:'УЧАСТВУЙ. РАЗВИВАЙСЯ. УСТАНАВЛИВАЙ РЕКОРДЫ.',
    communityButtonLabel:'Присоединиться',
    documentsDescription:'Правила, регламенты и технические требования.',
    documentsButtonLabel:'Перейти к документам',
    teamsEmptyTitle:'Твоя команда. Твой звук.',teamsEmptyDescription:'Публичные команды участников появятся здесь.',
     valuesTitle:'ПОЧЕМУ USD',valuesSubtitle:'БОЛЬШЕ, ЧЕМ СОРЕВНОВАНИЯ — ЭТО КУЛЬТУРА',
    valuesCards:[
      {id:'competitions',heading:'ОФИЦИАЛЬНЫЕ',subtitle:'СОРЕВНОВАНИЯ',description:'Продуманный путь до старта',path:'/stages',enabled:true},
      {id:'records',heading:'НОВЫЕ',subtitle:'РЕКОРДЫ',description:'Измерения и личная история',path:'/records',enabled:true},
      {id:'people',heading:'СИЛЬНОЕ',subtitle:'СООБЩЕСТВО',description:'Участники из разных городов',path:'/participants',enabled:true},
      {id:'culture',heading:'РАЗВИТИЕ',subtitle:'АВТОЗВУК-КУЛЬТУРЫ',description:'События, знания, поддержка',path:'/news',enabled:true},
      {id:'organization',heading:'ПРЕМИАЛЬНАЯ',subtitle:'ОРГАНИЗАЦИЯ',description:'Внимание к каждой детали',path:'/about',enabled:true},
    ],
    showNextStage:true,showLatestResults:true,showRecords:true,showParticipants:true,showLiveStream:true,showLiveResults:true},
  stream:{enabled:false,provider:'YOUTUBE',url:'',embedUrl:'',title:'USD LIVE',autoShowOnStageDay:true,showChat:false},
  liveResults:{enabled:true,stageId:null,refreshSeconds:5,showOnlyPublished:true},
  navigation:{items:[]},contacts:{},social:{},seo:{},legal:{},footer:{},
  registration:{enabled:true,price:2000,additionalClassPrice:2000,emailTemplates:[
    {id:'stage-registration-open',name:'Открытие регистрации',trigger:'STAGE_REGISTRATION_OPEN',enabled:true,subject:'Открыта регистрация: {{heading}} — USD',body:'{{intro}}\n\n{{details}}',footer:'Это информационное сообщение USD о соревнованиях. Вы получили его в связи с настройками уведомлений.',buttonLabel:'Открыть USD'},
    {id:'registration-confirmed',name:'Подтверждение регистрации',trigger:'REGISTRATION_CONFIRMED',enabled:true,subject:'Заявка подтверждена: {{stageName}}',body:'{{intro}}\n\n{{details}}',footer:'Это сервисное сообщение USD. Ответ почтового провайдера подтверждает принятие запроса, но не гарантирует попадание во входящие.',buttonLabel:'Открыть USD'},
    {id:'stage-reminder-3d',name:'Напоминание за 3 дня',trigger:'STAGE_REMINDER_3D',enabled:true,subject:'Напоминание: {{heading}} — USD',body:'{{intro}}\n\n{{details}}',footer:'Это сервисное сообщение USD для зарегистрированных участников.',buttonLabel:'Открыть USD'},
    {id:'stage-reminder-1d',name:'Напоминание за 1 день',trigger:'STAGE_REMINDER_1D',enabled:true,subject:'Напоминание: {{heading}} — USD',body:'{{intro}}\n\n{{details}}',footer:'Это сервисное сообщение USD для зарегистрированных участников.',buttonLabel:'Открыть USD'},
    {id:'auth-email-verification',name:'Подтверждение email аккаунта',trigger:'AUTH_EMAIL_VERIFICATION',enabled:true,subject:'Подтверждение email — USD',body:'{{intro}}',footer:'Если вы не регистрировались в USD, не переходите по ссылке. Она содержит персональный токен и не должна передаваться другим людям.',buttonLabel:'Подтвердить email'},
    {id:'auth-password-reset',name:'Восстановление пароля',trigger:'AUTH_PASSWORD_RESET',enabled:true,subject:'Восстановление пароля — USD',body:'{{intro}}',footer:'Если вы не запрашивали восстановление пароля, проигнорируйте письмо. Никому не сообщайте ссылку и токен.',buttonLabel:'Восстановить пароль'},
    {id:'auth-email-change',name:'Подтверждение нового email',trigger:'AUTH_EMAIL_CHANGE',enabled:true,subject:'Подтверждение нового email — USD',body:'{{intro}}',footer:'Ссылка действует 30 минут. Если вы не меняли email, не переходите по ссылке и обратитесь к администратору аккаунта.',buttonLabel:'Подтвердить новый email'}
  ]},
  catalogs:{teams:[],vibrationBrands:['STP','ComfortMat','Audior','Global'],componentBrands:[],componentModels:[],batteryTypes:[
    {code:'LTO',name:'LTO · литий-титанат',chemistry:'LTO',construction:'CELLS',isActive:true},
    {code:'LIFEPO4',name:'LiFePO₄ · литий-железо-фосфат',chemistry:'LFP',construction:'CELLS',isActive:true},
    {code:'NMC',name:'NMC · литий-никель-марганец-кобальт',chemistry:'NMC',construction:'CELLS',isActive:true},
    {code:'AGM',name:'AGM · свинцово-кислотный',chemistry:'LEAD_ACID',construction:'AGM',isActive:true},
    {code:'GEL',name:'GEL · свинцово-кислотный',chemistry:'LEAD_ACID',construction:'GEL',isActive:true},
    {code:'FLOODED',name:'Обычный свинцово-кислотный',chemistry:'LEAD_ACID',construction:'FLOODED',isActive:true},
    {code:'EFB',name:'EFB · улучшенный жидкостный',chemistry:'LEAD_ACID',construction:'EFB',isActive:true},
  ]},partners:[],news:[],
};

@Injectable()
export class SiteSettingsService{
  private readonly logger = new Logger(SiteSettingsService.name);
  constructor(private readonly prisma:PrismaService){}

  private logSaveFailure(phase: 'read' | 'merge' | 'upsert' | 'audit', error: unknown, sections: string[]) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? 'unknown')
      : 'unknown';
    // Never log settings values, tokens, email addresses, or document contents.
    this.logger.error('Site settings save failed: phase=' + phase + ', error=' + errorName + ', code=' + code + ', sections=' + sections.join(','));
  }
  private merge<T extends Record<string,any>>(base:T,value:unknown):T{
    if(!value||typeof value!=='object'||Array.isArray(value)) return base;
    return {...base,...value} as T;
  }
  private validateNavigation(value:unknown){
    if(value===undefined)return;
    if(!value||typeof value!=='object'||Array.isArray(value))
      throw new BadRequestException('Некорректные настройки меню.');
    const navigation=value as Record<string,unknown>;
    if(navigation.items===undefined)return;
    const allowed=new Set(['/','/stages','/results','/records','/participants','/teams','/news','/rules','/documents','/partners','/cars','/about','/contacts','/hall-of-fame','/equipment','/tools','/market']);
    if(!Array.isArray(navigation.items)||navigation.items.length>allowed.size)
      throw new BadRequestException('Меню содержит недопустимое количество пунктов.');
    const paths=new Set<string>();
    const ids=new Set<string>();
    for(const value of navigation.items){
      if(!value||typeof value!=='object'||Array.isArray(value))
        throw new BadRequestException('Некорректный пункт меню.');
      const item=value as Record<string,unknown>;
      if(typeof item.path!=='string'||!allowed.has(item.path)||paths.has(item.path))
        throw new BadRequestException('Недопустимая или повторяющаяся ссылка меню.');
      if(typeof item.id!=='string'||!(/^[a-z][a-z0-9-]{0,31}$/).test(item.id)||ids.has(item.id))
        throw new BadRequestException('Недопустимый идентификатор пункта меню.');
      if(typeof item.label!=='string'||item.label.trim().length===0||item.label.length>48||[...item.label].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127))
        throw new BadRequestException('Название пункта меню должно содержать от 1 до 48 символов.');
      if(typeof item.enabled!=='boolean'||!Number.isSafeInteger(item.sortOrder)||Number(item.sortOrder)<0||Number(item.sortOrder)>1000)
        throw new BadRequestException('Некорректный порядок или видимость пункта меню.');
      paths.add(item.path);ids.add(item.id);
    }
  }
  /**
   * The public partner directory is CMS-controlled, but its content must be
   * validated on the server. Existing legacy rows are preserved unchanged so
   * an unrelated settings edit never breaks because of historical data.
   */
  private validatePartners(value:unknown,previous:Record<string,unknown>[]){
    if(value===undefined)return;
    if(!Array.isArray(value))throw new BadRequestException('Некорректный список партнёров.');
    // Historical records remain editable, but do not grant new editorial slots.
    if(JSON.stringify(value)===JSON.stringify(previous))return;
    if(value.length>Math.max(200,previous.length))
      throw new BadRequestException('Некорректный список партнёров (максимум 200).');
    const ids=new Set<string>();
    for(const [index,raw] of value.entries()){
      if(!raw||typeof raw!=='object'||Array.isArray(raw))
        throw new BadRequestException('Некорректная запись партнёра.');
      const item=raw as Record<string,unknown>;
      const id=item.id;
      const oldLegacy=previous[index];
      if((id===undefined||id===null)&&oldLegacy&&JSON.stringify(oldLegacy)===JSON.stringify(item))continue;
      if(typeof id!=='string'||!id.trim()||id.length>100||/[\u0000-\u001f\u007f]/.test(id)||ids.has(id))
        throw new BadRequestException('У партнёра отсутствует уникальный идентификатор.');
      ids.add(id);
      const old=previous.find(row=>row?.id===id);
      if(old&&JSON.stringify(old)===JSON.stringify(item))continue;
      const text=(field:string,max:number,required=false)=>{
        const v=item[field];
        if(v===undefined||v===null)return !required;
        return typeof v==='string'&&v.length<=max&&(!required||v.trim().length>0)
          &&!(field==='description'?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(v);
      };
      if(!text('name',160,true)||!text('description',3000))
        throw new BadRequestException('Проверьте название и описание партнёра.');
      if(!['GENERAL','PREMIUM','REGULAR','STUDIO'].includes(String(item.tier)))
        throw new BadRequestException('Выберите категорию партнёра: генеральный, премиальный, обычный или студия-партнёр.');
      if(item.isActive!==undefined&&typeof item.isActive!=='boolean'
        ||item.isPublished!==undefined&&typeof item.isPublished!=='boolean'
        ||!old&&typeof item.isPublished!=='boolean')
        throw new BadRequestException('Укажите статус публикации и видимости партнёра.');
      if(item.sortOrder!==undefined&&(!Number.isSafeInteger(item.sortOrder)||Number(item.sortOrder)<0||Number(item.sortOrder)>100000))
        throw new BadRequestException('Некорректный порядок партнёра.');
      if(item.studioPlacement!==undefined&&(item.tier!=='STUDIO'||!isStudioPlacement(item.studioPlacement))
        ||item.tier!=='STUDIO'&&(item.studioProfile!=null||fromStudioApplication(id))){
        throw new BadRequestException('Выберите, где показывать студию: в партнёрах, в каталоге студий автозвука или в обоих разделах.');
      }
      const placement=item.tier==='STUDIO'?studioPlacement(item):null;
      // The CMS edits existing cards, but must never become an alternative
      // admission route. Only an authenticated owner with current public
      // profile consent can submit a studio; acceptance creates its card.
      // Preserve historical partner-only logos and existing data without
      // letting a manual logo become a new directory studio.
      if(item.tier==='STUDIO'&&(old?.tier!=='STUDIO'||
        (!fromStudioApplication(id)&&studioPlacement(old)==='PARTNERS'&&
        (placement!=='PARTNERS'||old.studioProfile==null&&item.studioProfile!=null)))) {
        throw new BadRequestException('Новая студия создаётся только по заявке владельца с открытым публичным профилем. Откройте раздел «Студии автозвука» и рассмотрите заявку.');
      }
      if(placement&&placement!=='PARTNERS'&&item.isPublished!==false&&!readStudioProfile(item.studioProfile)){
        throw new BadRequestException('Для публикации в каталоге студий автозвука заполните город, услуги, дату проверки и HTTPS-контакт студии.');
      }
      if(item.imageLayout!==undefined&&!readPartnerImageLayout(item.imageLayout))
        throw new BadRequestException('Проверьте оформление изображения партнёра: пропорции, масштаб и положение.');
      if(!text('website',2048))throw new BadRequestException('Некорректная ссылка партнёра.');
      if(item.website){
        try{
          const rawUrl=String(item.website);
          if(/\s|\\/.test(rawUrl))throw new Error('unsafe');
          const url=new URL(rawUrl);
          if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password)
            throw new Error('unsafe');
        }catch{throw new BadRequestException('Сайт партнёра должен быть корректной ссылкой https:// или http:// без логина и пароля.');}
      }
      if(item.photoUrl!==undefined&&item.photoUrl!==null){
        if(!text('photoUrl',2048))
          throw new BadRequestException('Некорректная ссылка на логотип партнёра.');
        const image=String(item.photoUrl);
        if(image){
          const local=image.startsWith('/')&&!image.startsWith('//');
          let remote=false;
          try{
            const url=new URL(image);
            remote=['https:','http:'].includes(url.protocol)&&!!url.hostname&&!url.username&&!url.password;
          }catch{/* Relative media paths are allowed. */}
          if(!local&&!remote||/\s|\\/.test(image))
            throw new BadRequestException('Логотип партнёра должен быть загруженным файлом или безопасной ссылкой.');
        }
      }
    }
  }
  /** News drafts never become public by omission; old unchanged imports remain editable. */
  private validateNews(value:unknown,previous:Record<string,unknown>[],writerVersion?:number){
    const assets=new Set<string>();
    if(value===undefined)return assets;
    if(!Array.isArray(value)||value.length>200)
      throw new BadRequestException('Некорректный список новостей (максимум 200).');
    if(JSON.stringify(value)===JSON.stringify(previous))return assets;
    const ids=new Set<string>();
    for(const [index,raw] of value.entries()){
      if(!raw||typeof raw!=='object'||Array.isArray(raw))
        throw new BadRequestException('Некорректная запись новости.');
      const item=raw as Record<string,unknown>;
      const id=item.id;
      const old=previous.find(row=>row?.id===id);
      if((id===undefined||id===null)&&previous[index]&&JSON.stringify(previous[index])===JSON.stringify(item))
        continue;
      if(typeof id!=='string'||!id.trim()||id.length>100||/[\u0000-\u001f\u007f]/.test(id)||ids.has(id))
        throw new BadRequestException('У новости должен быть уникальный идентификатор.');
      ids.add(id);
      if(old&&JSON.stringify(old)===JSON.stringify(item))continue;
      if(old?.articleFormat===2 && (item.articleFormat!==2 ||
        (writerVersion!==2 && (item.body!==old.body || JSON.stringify(item.blocks)!==JSON.stringify(old.blocks)))))
        throw new ConflictException('Обновите редактор: прежняя версия не сохраняет оформление этой статьи.');
      if(item.articleFormat!==undefined && (item.articleFormat!==2 || !Array.isArray(item.blocks)))
        throw new BadRequestException('Некорректная версия статьи.');
      const text=(field:string,max:number,required=false)=>{
        const v=item[field];
        return (!required&&(v===undefined||v===null))||(typeof v==='string'&&v.length<=max
          &&(!required||v.trim().length>0)
          &&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v));
      };
      if(!text('title',160,true)||!text('excerpt',500)||!text('body',30000))
        throw new BadRequestException('Проверьте заголовок, описание и текст новости.');
      if(typeof item.isPublished!=='boolean')
        throw new BadRequestException('Укажите публикацию новости явно. Черновик не публикуется автоматически.');
      const validDate=(value:unknown)=>typeof value==='string'&&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(value)&&Number.isFinite(Date.parse(value));
      if(item.createdAt!==undefined&&item.createdAt!==null&&!validDate(item.createdAt)
        ||item.publishedAt!==undefined&&item.publishedAt!==null&&!validDate(item.publishedAt)
        ||item.isPublished===true&&!validDate(item.publishedAt))
        throw new BadRequestException('Неверная дата публикации новости.');
      if(item.wiki!==null&&item.wiki!==undefined&&item.isPublished===true&&
         (!readWikiEditorial(item.wiki)||typeof item.body!=='string'||!item.body.trim())){
        throw new BadRequestException('Для публикации в базе знаний заполните текст, автора, дату проверки и от 1 до 5 источников HTTPS.');
      }
      for(const asset of newsPhotoReferences(item,true))assets.add(asset);
      for(const field of ['url','photoUrl']){
        const value=item[field];
        if(value===undefined||value===null||value==='')continue;
        if(!text(field,2048)||typeof value!=='string'||/\s|\\/.test(value))
          throw new BadRequestException('Некорректная ссылка новости.');
        if(field==='photoUrl'&&value.startsWith('/')&&!value.startsWith('//'))continue;
        try{
          const parsed=new URL(value);
          if(parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)
            throw new Error('unsafe');
        }catch{throw new BadRequestException('Ссылка новости должна быть безопасным HTTPS-адресом.');}
      }
    }
    return assets;
  }

  private validateCatalogs(value:unknown){
    if(value===undefined)return;
    if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Некорректный каталог.');
    const rawVehicle=(value as Record<string,unknown>).vehicleDirectory;
    if(rawVehicle!==undefined){
      if(!rawVehicle||typeof rawVehicle!=='object'||Array.isArray(rawVehicle))
        throw new BadRequestException('Некорректные изменения справочника автомобилей.');
      const directory=rawVehicle as Record<string,unknown>;
      if(!Array.isArray(directory.brands)||!Array.isArray(directory.models)
        ||directory.brands.length>10000||directory.models.length>10000)
        throw new BadRequestException('Превышен лимит изменений справочника автомобилей.');
      for(const [kind,entries] of [['brands',directory.brands],['models',directory.models]] as const){
        const seen=new Set<string>();
        for(const raw of entries){
          if(!raw||typeof raw!=='object'||Array.isArray(raw))
            throw new BadRequestException('Неверная запись справочника автомобилей.');
          const entry=raw as Record<string,unknown>;
          const id=entry.id,name=entry.name,brandId=entry.brandId;
          if(typeof id!=='string'||!id||id.length>1024||seen.has(id)
            ||typeof name!=='string'||!name.trim()||name.length>(kind==='brands'?100:120)
            ||/[\u0000-\u001f\u007f]/.test(name)
            ||typeof entry.isActive!=='boolean'
            ||entry.isArchived!==undefined&&typeof entry.isArchived!=='boolean'
            ||entry.isArchived===true&&entry.isActive===true
            ||kind==='models'&&(typeof brandId!=='string'||!brandId||brandId.length>1024))
            throw new BadRequestException('Неверные значения или дубли в справочнике автомобилей.');
          seen.add(id);
        }
      }
      assertBundledVehicleDirectoryLinks(directory as unknown as Parameters<typeof assertBundledVehicleDirectoryLinks>[0]);
    }
    const types=(value as Record<string,unknown>).batteryTypes;
    if(types===undefined)return;
    if(!Array.isArray(types)||types.length>40)throw new BadRequestException('Некорректный справочник аккумуляторов.');
    const seen=new Set<string>();
    const chemistry=new Set(['LTO','LFP','NMC','LEAD_ACID']);
    const construction=new Set(['CELLS','AGM','GEL','FLOODED','EFB']);
    for(const raw of types){
      if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Некорректный тип аккумулятора.');
      const item=raw as Record<string,unknown>;
      if(typeof item.code!=='string'||!/^[A-Z0-9_]{2,32}$/.test(item.code)||seen.has(item.code)
        ||typeof item.name!=='string'||!item.name.trim()||item.name.length>100
        ||typeof item.chemistry!=='string'||!chemistry.has(item.chemistry)
        ||typeof item.construction!=='string'||!construction.has(item.construction)
        ||typeof item.isActive!=='boolean')
        throw new BadRequestException('Некорректный тип аккумулятора или повтор кода.');
      if((item.chemistry==='LEAD_ACID')===(item.construction==='CELLS'))
        throw new BadRequestException('Для свинцово-кислотного аккумулятора укажите AGM, GEL, FLOODED или EFB; для литиевого — CELLS.');
      seen.add(item.code);
    }
  }
  private validateHomepage(value:unknown){
    if(!value||typeof value!=='object'||Array.isArray(value)) return;
    const homepage=value as Record<string,unknown>;
    for(const field of ['heroStageLabel','heroStageTagline','heroPulseHint','heroWatchLabel','heroPrimaryButtonLabel','heroCalendarButtonLabel','teamsEmptyTitle','teamsEmptyDescription']){
      if(homepage[field]!==undefined&&(typeof homepage[field]!=='string'||(homepage[field] as string).length>160))
        throw new BadRequestException('Неверный текст главной страницы.');
    }
    if(homepage.heroTopics!==undefined){
      if(!Array.isArray(homepage.heroTopics)||homepage.heroTopics.length>8||homepage.heroTopics.some((topic:unknown)=>typeof topic!=='string'||topic.length>40))
        throw new BadRequestException('Неверные подписи первого экрана.');
    }
    if(homepage.copy!==undefined){
      if(!homepage.copy||typeof homepage.copy!=='object'||Array.isArray(homepage.copy))
        throw new BadRequestException('Неверные тексты блоков главной.');
      const allowed=new Set([
        'nextStageEyebrow','nextStageDetailsButton','nextStageRegistrationButton',
        'nextStageEmptyEyebrow','nextStageEmptyTitle','nextStageEmptyDescription','nextStageAllButton',
        'latestResultsAllButton','latestResultsEmptyTitle','latestResultsEmptyDescription',
        'recordsAllButton','recordsEmptyTitle','recordsEmptyDescription','teamsAllButton',
        'broadcastEyebrow','broadcastDescription','liveEmptyTitle','liveEmptyDescription',
        'newsAllButton','newsEmptyTitle','newsEmptyDescription','partnersAllButton',
        'participantsAllButton','documentsEyebrow',
      ]);
      const copy=homepage.copy as Record<string,unknown>;
      if(Object.keys(copy).length>allowed.size)
        throw new BadRequestException('Слишком много текстов блоков главной.');
      for(const [key,value] of Object.entries(copy)){
        if(!allowed.has(key)||typeof value!=='string'||value.length>240||[...value].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127))
          throw new BadRequestException('Неверный текст блока главной: '+key);
      }
    }
    if(!Object.prototype.hasOwnProperty.call(homepage,'valuesCards')) return;
    const cards=homepage.valuesCards;
    if(!Array.isArray(cards)||cards.length>5) throw new BadRequestException('Неверный список карточек главной страницы.');
    const ids=new Set(['competitions','records','people','culture','organization']);
    const paths=new Set(['/stages','/records','/participants','/news','/about']);
    const seen=new Set<string>();
    for(const card of cards){
      if(!card||typeof card!=='object'||Array.isArray(card)) throw new BadRequestException('Неверная карточка главной страницы.');
      const item=card as Record<string,unknown>;
      if(typeof item.id!=='string'||!ids.has(item.id)||seen.has(item.id)) throw new BadRequestException('Неверный или повторяющийся идентификатор карточки.');
      seen.add(item.id);
      if(typeof item.path!=='string'||!paths.has(item.path)) throw new BadRequestException('Ссылка карточки должна вести на раздел USD.');
      if(typeof item.enabled!=='boolean') throw new BadRequestException('Неверная настройка видимости карточки.');
      for(const field of ['heading','subtitle','description']){
        if(typeof item[field]!=='string'||item[field].length>240) throw new BadRequestException('Текст карточки не должен превышать 240 символов.');
      }
    }
  }
  private homepageWithBlocks(value:unknown):SiteSettingsShape['homepage']{
    const homepage=this.merge(DEFAULTS.homepage,value);
    const blocks=Array.isArray(homepage.blocks)?[...homepage.blocks]:[];
    const known=new Set(blocks.map(block=>block?.id));
    // The values section existed before it was editable. Keep its old position
    // on sites whose saved block list predates the CMS editor.
    if(!known.has('values')){
      const index=blocks.findIndex(block=>block?.id==='next-stage');
      const valueBlock=DEFAULTS.homepage.blocks.find(block=>block.id==='values');
      if(valueBlock) blocks.splice(index<0?Math.min(2,blocks.length):index+1,0,valueBlock);
      known.add('values');
    }
    for(const block of DEFAULTS.homepage.blocks) if(!known.has(block.id)) blocks.push(block);
    return {...homepage,blocks};
  }
  private shape(row:any):SiteSettingsShape{
    const registration={...this.merge(DEFAULTS.registration,row?.registration)};
    // This LAN-only identity index is read by the inspection service, never CMS.
    delete registration.venueUsdIdSnapshot;
    return {
      market:readMarketStorefront(row?.market),
      branding:this.merge(DEFAULTS.branding,row?.branding),homepage:this.homepageWithBlocks(row?.homepage),
      stream:this.merge(DEFAULTS.stream,row?.stream),liveResults:this.merge(DEFAULTS.liveResults,row?.liveResults),
      navigation:{items:this.merge(DEFAULTS.navigation,row?.navigation).items},
      featureControls:effectiveFeatures(featureControlsFromNavigation(row?.navigation)),
      contacts:row?.contacts??DEFAULTS.contacts,social:row?.social??DEFAULTS.social,seo:row?.seo??DEFAULTS.seo,
      legal:row?.legal??DEFAULTS.legal,footer:row?.footer??DEFAULTS.footer,registration,
      catalogs:this.merge(DEFAULTS.catalogs,row?.catalogs),partners:Array.isArray(row?.partners)?row.partners:DEFAULTS.partners,news:Array.isArray(row?.news)?row.news:DEFAULTS.news,
      updatedAt:row?.updatedAt?.toISOString?.(),
    };
  }
  async getPublishedRulesSnapshot() {
    const settings = this.shape(await this.prisma.siteSettings.findUnique({ where: { id: 'default' } }));
    const registration = settings.registration as Record<string, any>;
    const published = registration.rulesDocument?.published;
    if (!published || !Array.isArray(published.blocks) || !published.blocks.length) return null;
    return {
      revisionId: String(published.id ?? ''),
      fileName: String(published.fileName ?? 'Регламент USD'),
      url: String(published.url ?? ''),
      publishedAt: String(published.publishedAt ?? published.createdAt ?? ''),
      capturedAt: new Date().toISOString(),
      blocks: published.blocks,
    };
  }
  private async effectiveSettingsSource(publicOnly=false){
    return this.prisma.$transaction(async tx=>{
      const row=await tx.siteSettings.findUnique({where:{id:'default'}});
      if(!row)return null;
      const snapshot=await studioAuthoritySnapshot(tx,row.partners);
      if(!publicOnly)return {...row,partners:snapshot.effective};
      // Dynamic authority is independent of historical publication flags. Keep
      // ordinary/BOTH partner logos, but never project an unowned studio profile.
      const ids=snapshot.effective.flatMap(value=>{const partner=asStudioObject(value);return partner.tier==='STUDIO'&&typeof partner.id==='string'?[partner.id]:[]});
      const eligible=await studioPublicOwnerIds(tx,ids,studioPublicationVersion(row.legal));
      const partners=snapshot.effective.flatMap(value=>{
        const partner=asStudioObject(value);
        if(partner.tier!=='STUDIO'||eligible.has(partner.id as string))return [value];
        const logo=publicPartnerCard(partner,false);
        return logo?[logo as Prisma.JsonValue]:[];
      });
      if(!snapshot.active.size)return {...row,partners};
      // The old publisher must never serve an archived/edited frozen work
      // after relational cutover. Its profile metadata remains compatible;
      // full portfolio is retrieved only through the dedicated public API.
      const activeIds=[...snapshot.active.keys()];
      const authorities=await tx.$queryRaw<{studioId:string}[]>`SELECT "studioId" FROM "StudioPortfolioAuthority"
       WHERE active AND "studioId" IN (${Prisma.join(activeIds)})`;
      const active=new Set(authorities.map(entry=>entry.studioId));
      return {...row,partners:partners.map(partner=>active.has(asStudioObject(partner).id as string)?studioMetadataOnly(partner):partner)};
    },{isolationLevel:'RepeatableRead'});
  }
  async getAdmin(role:'ADMIN'|'PARTICIPANT'='ADMIN'){const row=await this.effectiveSettingsSource();const settings=this.shape(row);if(role!=='ADMIN')settings.news=ordinaryCmsNews(settings.news);settings.catalogs={...settings.catalogs,_revision:catalogRevision(row?.catalogs)};return {success:true,settings:{...settings,_newsArticleFormat:2,_newsRevision:siteContentRevision(settings.news),_partnersRevision:siteContentRevision(settings.partners),_marketRevision:siteContentRevision([settings.market])}};}
  // Account pages need only the configured logo, not the public news, studio
  // portfolios, legal documents or catalogs. An empty installation is valid.
  async getPublicBranding() {
    const row = await this.prisma.siteSettings.findUnique({
      where: { id: 'default' }, select: { branding: true },
    });
    const branding = row?.branding;
    const url = branding && typeof branding === 'object' && !Array.isArray(branding)
      ? branding.logoUrl : null;
    const logoUrl = typeof url === 'string' ? url.trim() || null : null;
    return rewriteLegacyPublicMediaUrls({ logoUrl }, process.env.API_PUBLIC_URL ?? 'https://api.usd-russia.ru');
  }
  /** Compact clients never fetch the growing canonical studio JSON into the
   * application process just to discard it again. The old API keeps its
   * published contract for already installed clients and rollback readers. */
  private async compactPublicSource(){
    return this.prisma.$transaction(async tx=>{
      const row=await tx.siteSettings.findUnique({where:{id:'default'},select:{branding:true,homepage:true,stream:true,liveResults:true,
        navigation:true,contacts:true,social:true,seo:true,legal:true,footer:true,registration:true,market:true,news:true,updatedAt:true}});
      if(!row)return null;
      const official=await tx.$queryRaw<{value:Record<string,unknown>}[]>`
       SELECT CASE WHEN partner->>'tier'='STUDIO' THEN (partner-'studioProfile')||
        jsonb_build_object('studioProfile',CASE WHEN partner->'studioProfile' IS NOT NULL AND partner->'studioProfile'<>'null'::jsonb THEN '{}'::jsonb ELSE 'null'::jsonb END)
        ELSE partner END AS value
       FROM "SiteSettings" settings CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(settings.partners)='array' THEN settings.partners ELSE '[]'::jsonb END)
        WITH ORDINALITY AS rows(partner,ordinality)
       WHERE settings.id='default' AND jsonb_typeof(partner)='object'
        AND COALESCE(partner->>'id','')!~*'^studio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND (partner->>'tier' IS DISTINCT FROM 'STUDIO' OR partner->>'studioPlacement' IS DISTINCT FROM 'USD_PRO')
       ORDER BY ordinality`;
      return {...row,partners:official.map(entry=>entry.value)};
    },{isolationLevel:'RepeatableRead'});
  }
  async getPublic(view?: string) {
    // Opt-in compact readers do not receive community work documents. Older
    // reader URLs retain exactly the previous publisher contract.
    const compact=view==='compact'||view==='compact-documents';
    if(compact)view=view==='compact'?'site':'documents';
    const s = this.shape(compact?await this.compactPublicSource():await this.effectiveSettingsSource(true));
    const legacyMarketPaused=customerStorefrontPaused(s.market)||(s.featureControls?.marketPilot===true&&await commercialModePresent(this.prisma));
    const legal = s.legal as Record<string, any>;
    const publicLegalApproved = legal.legalApproved === true
      && Boolean(String(legal.ipName ?? '').trim())
      && Boolean(String(legal.operatorAddress ?? '').trim())
      && Boolean(String(legal.personalDataEmail ?? '').trim())
      && Boolean(String(legal.privacyText ?? '').trim())
      && Boolean(String(legal.consentText ?? '').trim())
      && Boolean(String(legal.termsText ?? '').trim());
    const publicRegistration = { ...s.registration } as Record<string, any>;
    delete publicRegistration.emailTemplates;
    delete publicRegistration.pushTemplates;
    // The signed venue admission list contains private disciplinary identities.
    // It is read only by server-side registration/result gates, never by public CMS.
    delete publicRegistration.venueDisqualificationSnapshot;
    return {
      success: true,
      settings: rewriteLegacyPublicMediaUrls({
        branding: s.branding,
        homepage: s.homepage,
        stream: s.stream,
        liveResults: s.liveResults,
        navigation: s.navigation,
        contacts: s.contacts,
        social: s.social,
        seo: s.seo,
        footer: s.footer,
        market: {catalogTitle:s.market.catalogTitle,catalogIntro:s.market.catalogIntro,storefrontPaused:legacyMarketPaused,...(commercialStorefrontNavigationOpen(s.featureControls?.marketPilot,s.market)?{commercialStorefrontOpen:true as const}:{})},
        features:{...s.featureControls,marketSandbox:s.featureControls?.marketPilot===true&&marketSandboxEnabled()},
        ...(!view ? {catalogs: s.catalogs} : {}),
        registration: view === 'site' ? {} : {
          ...(view === 'documents' ? {rulesText: publicRegistration.rulesText} : publicRegistration),
          ...(s.registration.rulesDocument ? { rulesDocument: { published: (s.registration.rulesDocument as any).published ?? null } } : {}),
        },
        ...(compact?{studioCatalog:{protocol:1}}:{}),
        partners: s.partners.flatMap(partner => {
          const projected=publicPartnerCard(partner,!compact&&s.featureControls?.usdPro===true);
          return projected?[projected]:[];
        }),
        news: s.news.filter((item: any) => item&&typeof item==='object'&&!Array.isArray(item)&&item.isPublished!==false&&
          (!isWikiCmsRow(item)||(s.featureControls?.wiki===true&&visibleWikiArticle(item)))).map((item: any) => ({
            ...Object.fromEntries(Object.entries(item).filter(([key])=>
              ['id','title','excerpt','body','photoUrl','url','isPublished','publishedAt','createdAt'].includes(key))),
            ...(Array.isArray(item.blocks)?{blocks:readNewsBlocks(item),...(item.articleFormat===2?{articleFormat:2}:{})}:{}),
            ...(item.wiki ? {wiki:readWikiEditorial(item.wiki)} : {}),
          })),
        legal: {
          legalApproved: publicLegalApproved,
          legalVersion: publicLegalApproved ? (legal.legalVersion ?? null) : null,
          legalApprovedAt: publicLegalApproved ? (legal.legalApprovedAt ?? null) : null,
          ipName: legal.ipName ?? '',
          inn: legal.inn ?? '',
          ogrnip: legal.ogrnip ?? '',
          operatorAddress: legal.operatorAddress ?? '',
          personalDataEmail: legal.personalDataEmail ?? '',
          copyrightHolder: legal.copyrightHolder ?? '',
          privacyUrl: legal.privacyUrl ?? '',
          consentUrl: legal.consentUrl ?? '',
          termsUrl: legal.termsUrl ?? '',
          rulesUrl: legal.rulesUrl ?? '',
          privacyText: publicLegalApproved && view !== 'site' ? (legal.privacyText ?? '') : '',
          consentText: publicLegalApproved && view !== 'site' ? (legal.consentText ?? '') : '',
          termsText: publicLegalApproved && view !== 'site' ? (legal.termsText ?? '') : '',
          documents: publicLegalApproved && legal.documents && typeof legal.documents === 'object' ? legal.documents : {},
        },
      }, process.env.API_PUBLIC_URL ?? 'https://api.usd-russia.ru'),
    };
  }
  private mergeRegistration(currentValue: unknown, incomingValue: unknown): Record<string, any> {
    const current = currentValue && typeof currentValue === 'object' && !Array.isArray(currentValue)
      ? currentValue as Record<string, any> : DEFAULTS.registration;
    const incoming = incomingValue && typeof incomingValue === 'object' && !Array.isArray(incomingValue)
      ? incomingValue as Record<string, any> : {};
    // Automatic PUSH templates are edited through /push/admin/templates with a
    // revision guard; generic CMS forms may contain stale registration snapshots.
    const {pushTemplates: _ignoredPushTemplates,...editableIncoming}=incoming;
    const currentDocument = current.rulesDocument && typeof current.rulesDocument === 'object'
      ? current.rulesDocument as Record<string, any> : {};
    const incomingDocument = incoming.rulesDocument && typeof incoming.rulesDocument === 'object'
      ? incoming.rulesDocument as Record<string, any> : {};
    const versions: any[] = [];
    const seen = new Set<string>();
    const addVersion = (version: any) => {
      if (!version || typeof version !== 'object' || !version.id) return;
      const id = String(version.id);
      if (seen.has(id)) return;
      seen.add(id);
      versions.push(version);
    };
    for (const version of Array.isArray(currentDocument.publishedVersions) ? currentDocument.publishedVersions : []) addVersion(version);
    const currentPublished = currentDocument.published ?? null;
    const currentPublishedId = String(currentPublished?.id ?? '');
    for (const version of Array.isArray(incomingDocument.publishedVersions) ? incomingDocument.publishedVersions : []) {
      if (String(version?.id ?? '') !== currentPublishedId) addVersion(version);
    }
    const incomingPublished = incomingDocument.published ?? currentPublished;
    const archivedRevisionId = String(incomingPublished?.id ?? '');
    const archivedRevision = Array.isArray(currentDocument.publishedVersions)
      ? currentDocument.publishedVersions.find((version: any) => String(version?.id ?? '') === archivedRevisionId)
      : undefined;
    if (archivedRevision && archivedRevisionId !== currentPublishedId) {
      throw new BadRequestException(
        'Нельзя повторно использовать ID опубликованной редакции регламента. Для восстановления создайте новую редакцию.',
      );
    }
    let published = incomingPublished;
    if (currentPublished && incomingPublished?.id === currentPublished.id) published = currentPublished;
    else if (currentPublished) addVersion(currentPublished);
    const drafts = Array.isArray(incomingDocument.drafts)
      ? incomingDocument.drafts
      : Array.isArray(currentDocument.drafts) ? currentDocument.drafts : [];
    return {
      ...current,
      ...editableIncoming,
      rulesDocument: { ...currentDocument, ...incomingDocument, published, publishedVersions: versions, drafts },
    };
  }
  async previewBrandMerge(input:MergeInput){
    const row=await this.prisma.siteSettings.findUnique({where:{id:'default'}});
    if(!row)throw new BadRequestException('Сначала сохраните настройки сайта.');
    const plan=planBrandMerge(row.catalogs as Record<string,unknown>,input);
    const {catalogs,...preview}=plan;
    return {...preview,revision:catalogRevision(row.catalogs)};
  }
  async mergeBrands(input:MergeInput & {revision:string},userId:string){
    if(typeof input?.revision!=='string')throw new BadRequestException('Необходим актуальный предпросмотр.');
    return this.prisma.$transaction(async tx=>{
      await lockSiteSettings(tx);
      const row=await tx.siteSettings.findUnique({where:{id:'default'}});
      if(!row)throw new BadRequestException('Сначала сохраните настройки сайта.');
      if(input.revision!==catalogRevision(row.catalogs))throw new ConflictException('Справочник изменился. Повторите предпросмотр.');
      const plan=planBrandMerge(row.catalogs as Record<string,unknown>,input);
      await tx.siteSettings.update({where:{id:'default'},data:{catalogs:plan.catalogs}});
      await tx.auditLog.create({data:{userId,action:'COMPONENT_BRANDS_MERGED',entity:'SiteSettings',entityId:'default',metadata:{sourceId:input.sourceId,targetId:input.targetId,scope:input.scope,models:plan.models,collisions:plan.collisions}}});
      return {success:true,models:plan.models,collisions:plan.collisions};
    });
  }
  async update(input:Partial<SiteSettingsShape>,userId:string,role:'ADMIN'|'PARTICIPANT'='ADMIN'){
    const sections = Object.keys(input ?? {}).filter(key=>key!=='_marketRevision');
    let phase: 'read' | 'merge' | 'upsert' | 'audit' = 'read';
    try {
      return await this.prisma.$transaction(async tx=>{
      await lockSiteSettings(tx);
      // All active owner writers share this source lock. Editorial replace
      // reads one authority snapshot and cannot race an activation or change
      // an active studio through its immutable legacy row.
      await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
      const currentRow=await tx.siteSettings.findUnique({where:{id:'default'}});
      const authority=await studioAuthoritySnapshot(tx,currentRow?.partners);
      const current=this.shape(currentRow?{...currentRow,partners:authority.effective}:currentRow);
      const incomingRegistration=input.registration;
      if(incomingRegistration&&typeof incomingRegistration==='object'&&Object.hasOwn(incomingRegistration,'venueUsdIdSnapshot'))
        throw new BadRequestException('Индекс USD ID устанавливается только из подписанного пакета этапа.');
      // Read the private JSON member from the locked *current raw row*, not
      // via the sanitized CMS shape or a possibly stale browser snapshot.
      const currentRegistration=currentRow?.registration as Record<string,unknown>|null|undefined;
      const editableRegistration=incomingRegistration?this.mergeRegistration(current.registration,incomingRegistration):current.registration;
      const registration=currentRegistration&&Object.hasOwn(currentRegistration,'venueUsdIdSnapshot')
        ?{...editableRegistration,venueUsdIdSnapshot:currentRegistration.venueUsdIdSnapshot}:editableRegistration;
      // Compare-and-swap under the same PostgreSQL advisory transaction lock.
      // A stale ADMIN page must not silently replace another ADMIN's news,
      // partner logo layout, publishing status or historical CMS content.
      const contentInput=input as Partial<SiteSettingsShape>&{_newsRevision?:string;_newsWriterVersion?:number;_partnersRevision?:string;_marketRevision?:string};
      const editableNews=role==='ADMIN'?current.news:ordinaryCmsNews(current.news);
      if(input.news!==undefined&&contentInput._newsRevision!==siteContentRevision(editableNews))
        throw new ConflictException('Новости изменились другим администратором. Обновите страницу и повторите действие.');
      if(input.partners!==undefined&&contentInput._partnersRevision!==siteContentRevision(current.partners))
        throw new ConflictException('Партнёры изменились другим администратором. Обновите страницу и повторите действие.');
      if(input.market!==undefined&&contentInput._marketRevision!==siteContentRevision([current.market]))
        throw new ConflictException('Настройки магазина изменились. Обновите страницу и повторите действие.');
      const incomingCatalogs=input.catalogs && typeof input.catalogs==='object' ? {...input.catalogs} : undefined;
      if(incomingCatalogs && ('componentBrands' in incomingCatalogs || 'componentModels' in incomingCatalogs || 'vehicleDirectory' in incomingCatalogs) && incomingCatalogs._revision!==catalogRevision(currentRow?.catalogs)) throw new ConflictException('Справочник изменился. Обновите страницу и повторите действие.');
      if(incomingCatalogs) delete incomingCatalogs._revision;
      if(incomingCatalogs) assertMergedCatalogAliasesPreserved(current.catalogs,incomingCatalogs);
      input={...input,catalogs:incomingCatalogs};
      if(role!=='ADMIN'&&input.featureControls!==undefined)
        input={...input,featureControls:delegatedFeaturePatch(input.featureControls,current.featureControls?.wiki) as FeatureControls};
      phase = 'merge';
      this.validateHomepage(input.homepage);
      this.validateNavigation(input.navigation);
      if(input.featureControls!==undefined&&process.env.USD_VENUE_LAN_MODE==='true')
        throw new BadRequestException('Изменяйте эти функции в онлайн-админке USD.');
      this.validateCatalogs(input.catalogs);
      input={...input,partners:retainStudioOwnerVisibilityInPartnerPatch(
        retainStudioArticlesInPartnerPatch(input.partners,current.partners),current.partners)};
      this.validatePartners(input.partners,current.partners);
      // Check admission before validating ordinary data and only validate the
      // delegated replacement slice. Historical private rows stay unmodified
      // even if they contain old malformed content/IDs.
      const mergedNews=role!=='ADMIN'&&input.news!==undefined
        ?mergeDelegatedCmsNews(current.news,input.news):input.news;
      const newsAssetIds=this.validateNews(input.news,editableNews,contentInput._newsWriterVersion);
      if(newsAssetIds.size){
        const existing=await tx.mediaUpload.findMany({where:{targetType:'SITE_ASSET',targetId:{in:[...newsAssetIds]},
          completedAt:{not:null},contentType:{in:['image/jpeg','image/png','image/webp']}},select:{targetId:true}});
        if(new Set(existing.map(row=>row.targetId)).size!==newsAssetIds.size)
          throw new BadRequestException('Все фотографии статьи должны быть загружены перед сохранением.');
      }
      const currentLegal = current.legal as Record<string, any>;
      const incomingLegal = input.legal && typeof input.legal === 'object' ? input.legal as Record<string, any> : null;
      const incomingContacts = input.contacts as Record<string, any> | undefined;
      const contactChanged = Boolean(incomingContacts && Object.prototype.hasOwnProperty.call(incomingContacts, 'email') && incomingContacts.email !== current.contacts.email);
      let legal: Record<string, any> = currentLegal;
      if (incomingLegal) {
        const contentKeys = ['ipName', 'inn', 'ogrnip', 'operatorAddress', 'personalDataEmail', 'copyrightHolder', 'privacyUrl', 'consentUrl', 'termsUrl', 'rulesUrl', 'privacyText', 'consentText', 'termsText', 'documents'];
        const contentChanged = contactChanged || contentKeys.some((key) => {
          if (!Object.prototype.hasOwnProperty.call(incomingLegal, key)) return false;
          const before = currentLegal[key];
          const after = incomingLegal[key];
          return key === 'documents' ? JSON.stringify(before ?? {}) !== JSON.stringify(after ?? {}) : before !== after;
        });
        legal = { ...currentLegal, ...incomingLegal };
        if (contentChanged) {
          legal = { ...legal, legalApproved: false, legalApprovedAt: null, legalApprovedBy: null };
        } else if (incomingLegal.legalApproved === true && currentLegal.legalApproved !== true) {
          const contactEmail = incomingContacts?.email ?? current.contacts.email ?? (input.footer as Record<string, any> | undefined)?.email ?? (current.footer as Record<string, any>).email;
          const missing = [
            !String(legal.ipName ?? '').trim() && 'наименование/ФИО оператора',
            !String(legal.operatorAddress ?? '').trim() && 'адрес оператора',
            !String(legal.personalDataEmail ?? '').trim() && 'контакт для обращений по персональным данным',
            !String(legal.privacyText ?? '').trim() && 'политика обработки данных',
            !String(legal.consentText ?? '').trim() && 'согласие на обработку данных',
            !String(legal.termsText ?? '').trim() && 'пользовательское соглашение',
            !String(contactEmail ?? '').trim() && 'контактный email оператора',
          ].filter(Boolean);
          if (missing.length) throw new BadRequestException('Нельзя утвердить юридические документы: заполните ' + missing.join(', ') + '.');
          const missingDocs = missingLegalDocumentKeys(legal.documents);
          if (missingDocs.length) {
            throw new BadRequestException('Нельзя утвердить юридические документы: загрузите ' +
              missingDocs.map(key => LEGAL_DOCUMENT_LABELS[key]).join(', ') + '.');
          }
          legal = { ...legal, legalApproved: true, legalApprovedAt: new Date().toISOString(), legalApprovedBy: userId, legalVersion: String(Number(currentLegal.legalVersion ?? 0) + 1) };
        } else if (incomingLegal.legalApproved === false) {
          legal = { ...legal, legalApproved: false, legalApprovedAt: null, legalApprovedBy: null };
        }
      } else if (contactChanged && currentLegal.legalApproved === true) {
        legal = { ...currentLegal, legalApproved: false, legalApprovedAt: null, legalApprovedBy: null };
      }
      const market=input.market===undefined?current.market:parseMarketStorefront(input.market,current.market);
      const eventPickup=market.eventPickup;
      if(eventPickup&&(current.market.eventPickup?.stageId!==eventPickup.stageId||current.market.eventPickup?.warehouseId!==eventPickup.warehouseId)){
        const [stage,warehouse]=await Promise.all([
          tx.stage.findFirst({where:{id:eventPickup.stageId,...russianStageWhere(),isDeleted:false,status:{in:[...pickupStageStatus]}},select:{id:true}}),
          tx.marketWarehouse.findFirst({where:{id:eventPickup.warehouseId,isActive:true},select:{id:true}}),
        ]);
        if(!stage||!warehouse)throw new BadRequestException('Выберите опубликованный этап и действующую точку выдачи.');
      }
      const next={
        market,
        branding:this.merge(current.branding,input.branding),homepage:this.merge(current.homepage,input.homepage),
        stream:this.merge(current.stream,input.stream),liveResults:this.merge(current.liveResults,input.liveResults),
        navigation:{items:input.navigation?.items??current.navigation.items,featureControls:input.featureControls===undefined
          ?featureControlsFromNavigation(currentRow?.navigation)
          :patchFeatureControls(featureControlsFromNavigation(currentRow?.navigation),input.featureControls)},
        contacts:input.contacts??current.contacts,
        social:input.social??current.social,seo:input.seo??current.seo,legal,
        footer:input.footer??current.footer,registration,
        catalogs:this.merge(current.catalogs,input.catalogs),partners:input.partners??current.partners,news:mergedNews??current.news,
      };
      phase = 'upsert';
      // Site settings are persisted as JSON columns. Normalize the merged settings
      // to plain JSON before passing them to Prisma: UI forms can round-trip
      // optional/undefined properties and browser objects that Prisma's JSON
      // input validator rejects even though the settings themselves are valid.
      // The CMS still accepts its existing revisioned combined list, but
      // active owner rows are written to their canonical registry, and their
      // legacy slots remain byte-for-byte unchanged. No second write source.
      for(const [id,entry] of authority.active){
        const desired=next.partners.find(partner=>partner?.id===id);
        if(!desired)throw new ConflictException('Нельзя удалить привязанную студию из каталога.');
        if(catalogRevision(desired)!==catalogRevision(entry.payload))
          await tx.studioRegistry.update({where:{studioId:id},data:{payload:JSON.parse(JSON.stringify(desired)) as Prisma.InputJsonObject}});
      }
      const legacyPartners=next.partners.map(partner=>authority.active.get(asStudioObject(partner).id as string)?.legacySnapshot??partner);
      const persisted = JSON.parse(JSON.stringify({...next,partners:legacyPartners})) as typeof next;
      const row = await tx.siteSettings.upsert({
        where: { id: 'default' },
        create: { id: 'default', ...persisted } as any,
        update: { ...persisted } as any,
      });
      phase = 'audit';
      await tx.auditLog.create({data:{userId,action:'SITE_SETTINGS_UPDATED',entity:'SiteSettings',entityId:'default',metadata:{sections}}});
      const settings=this.shape({...row,partners:await effectiveStudioRows(tx,row.partners)});if(role!=='ADMIN')settings.news=ordinaryCmsNews(settings.news);settings.catalogs={...settings.catalogs,_revision:catalogRevision(row.catalogs)};
      return {success:true,settings:{...settings,_newsArticleFormat:2,_newsRevision:siteContentRevision(settings.news),_partnersRevision:siteContentRevision(settings.partners),_marketRevision:siteContentRevision([settings.market])}};
      });
    } catch (error) {
      // Expected validation errors remain 4xx and are not logged as server failures.
      if (!(error instanceof HttpException) || error.getStatus() >= 500) {
        this.logSaveFailure(phase, error, sections);
      }
      throw error;
    }
  }
}
