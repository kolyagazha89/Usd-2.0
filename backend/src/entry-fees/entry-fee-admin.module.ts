import { Module } from '@nestjs/common';
import { EntryFeeAdminController } from './entry-fee-admin.controller';
import { EntryFeeAdminService } from './entry-fee-admin.service';

@Module({controllers:[EntryFeeAdminController],providers:[EntryFeeAdminService]})
export class EntryFeeAdminModule {}
