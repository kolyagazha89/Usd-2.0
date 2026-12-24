import {ResourceSampler} from './resource-sampler';
import {Module} from '@nestjs/common';
import {MediaModule} from '../media/media.module';
import {SystemHealthController} from './system-health.controller';
@Module({imports:[MediaModule],controllers:[SystemHealthController],providers:[ResourceSampler]})
export class SystemHealthModule {}
