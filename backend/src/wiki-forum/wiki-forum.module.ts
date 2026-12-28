import {Module} from '@nestjs/common';
import {WikiForumController} from './wiki-forum.controller';
import {WikiForumService} from './wiki-forum.service';
@Module({controllers:[WikiForumController],providers:[WikiForumService],exports:[WikiForumService]})
export class WikiForumModule{}
