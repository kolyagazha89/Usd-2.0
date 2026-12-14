import {Module} from '@nestjs/common';
import {AudioToolsController} from './audio-tools.controller';
import {AudioToolsService} from './audio-tools.service';

@Module({controllers:[AudioToolsController],providers:[AudioToolsService]})
export class AudioToolsModule{}
