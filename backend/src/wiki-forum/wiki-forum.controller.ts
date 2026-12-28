import {Body,Controller,Delete,Get,Header,Param,Patch,Post,Put,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {ForumBestDto,ForumCategoryDto,ForumCreatePostDto,ForumCreateThreadDto,ForumEditPostDto,ForumEditThreadDto,ForumModerateDto,ForumPromoteDto,ForumReportDto,ForumReportResolveDto} from './wiki-forum.dto';
import {WikiForumService} from './wiki-forum.service';
@Controller('wiki/forum')
export class WikiForumController{
 constructor(private readonly service:WikiForumService){}
 @Public() @Header('Cache-Control','no-store') @Get('categories')
 categories(){return this.service.categories()}
 @Public() @Header('Cache-Control','no-store') @Get('threads')
 list(@Query() query:{page?:string;category?:string;tag?:string;q?:string;sort?:string;filter?:string}){
  return this.service.list({page:query.page,category:query.category,tag:query.tag,q:query.q,sort:query.sort,filter:query.filter})
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me')
 me(@Req() req:AuthenticatedRequest){return this.service.me(req.user)}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/notifications')
 notifications(@Req() req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.notifications(req.user,query.page)}
 @Roles('PARTICIPANT') @Put('me/notifications/:id')
 readNotification(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.readNotification(req.user,id)}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/subscriptions')
 subscriptions(@Req() req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.subscriptions(req.user,query.page)}
 @Public() @Header('Cache-Control','no-store') @Get('threads/:id')
 thread(@Param('id') id:string,@Query() query:{page?:string}){return this.service.thread(id,query.page)}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('threads/:id/me')
 threadMine(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query() query:{page?:string}){return this.service.thread(id,query.page,req.user)}
 @Roles('PARTICIPANT') @Post('threads')
 create(@Req() req:AuthenticatedRequest,@Body() dto:ForumCreateThreadDto){return this.service.createThread(req.user,dto)}
 @Roles('PARTICIPANT') @Patch('threads/:id')
 edit(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumEditThreadDto){return this.service.editThread(req.user,id,dto)}
 @Roles('PARTICIPANT') @Post('threads/:id/posts')
 answer(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumCreatePostDto){return this.service.createPost(req.user,id,dto)}
 @Roles('PARTICIPANT') @Patch('threads/:id/posts/:postId')
 editPost(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('postId') postId:string,@Body() dto:ForumEditPostDto){return this.service.editPost(req.user,id,postId,dto)}
 @Roles('PARTICIPANT') @Put('threads/:id/best')
 best(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumBestDto){return this.service.bestAnswer(req.user,id,dto)}
 @Roles('PARTICIPANT') @Put('threads/:id/subscription')
 subscribe(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.subscribe(req.user,id,true)}
 @Roles('PARTICIPANT') @Delete('threads/:id/subscription')
 unsubscribe(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.subscribe(req.user,id,false)}
 @Roles('PARTICIPANT') @Post('threads/:id/reports')
 report(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumReportDto){return this.service.report(req.user,id,dto)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/reports')
 reports(@Req() req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.adminReports(req.user,query.page)}
 @Roles('ADMIN') @Patch('admin/reports/:id')
 resolve(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumReportResolveDto){return this.service.resolveReport(req.user,id,dto)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/categories')
 adminCategories(@Req() req:AuthenticatedRequest){return this.service.adminCategories(req.user)}
 @Roles('ADMIN') @Put('admin/categories')
 category(@Req() req:AuthenticatedRequest,@Body() dto:ForumCategoryDto){return this.service.saveCategory(req.user,dto)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/threads')
 adminThreads(@Req() req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.adminThreads(req.user,query.page)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/threads/:id')
 adminThread(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query() query:{page?:string}){return this.service.adminThread(req.user,id,query.page)}
 @Roles('ADMIN') @Patch('admin/threads/:id')
 moderateThread(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumModerateDto){return this.service.moderate(req.user,id,null,dto)}
 @Roles('ADMIN') @Patch('admin/threads/:id/posts/:postId')
 moderatePost(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('postId') postId:string,@Body() dto:ForumModerateDto){return this.service.moderate(req.user,id,postId,dto)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/threads/:id/promotion')
 promotion(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.promotionPreview(req.user,id)}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/threads/:id/promotion')
 promote(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ForumPromoteDto){return this.service.promote(req.user,id,dto)}
}
