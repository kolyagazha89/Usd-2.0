export const catalogRequestNotification = (request:{id:string;createdAt?:Date}) => ({
 eventKey:'catalog-request:'+request.id,kind:'CATALOG_REQUEST',sourceId:request.id,
 title:'Запрос на добавление комплектующего',
 body:'Участник предложил новое оборудование. Проверьте запрос в справочнике комплектующих.',
 path:'/admin/components?tab=requests',...(request.createdAt?{createdAt:request.createdAt}:{}),
});

/** Canonical destinations are derived from the durable event kind, never an
 * arbitrary URL persisted in a notification. Each event contributes once. */
export const adminNotificationSections={
 CATALOG_REQUEST:{section:'/admin/components',path:'/admin/components?tab=requests'},
 PROFILE_LINK_REQUEST:{section:'/admin/profile-links',path:'/admin/profile-links'},
 PROFILE_LINKED:{section:'/admin/participants',path:'/admin/participants'},
 CAR_MERGE_REQUEST:{section:'/admin/car-merges',path:'/admin/car-merges'},
 WIKI_REVIEW:{section:'/admin/wiki?tab=moderation',path:'/admin/wiki?tab=moderation'},
 STUDIO_APPLICATION:{section:'/admin/partners?section=usd-pro',path:'/admin/partners?section=usd-pro'},
 WIKI_FORUM_REPORT:{section:'/admin/wiki?tab=forum',path:'/admin/wiki?tab=forum'},
} as const;
export function adminNotificationDestination(kind:string){
 return Object.hasOwn(adminNotificationSections,kind)?adminNotificationSections[kind as keyof typeof adminNotificationSections]:null;
}
