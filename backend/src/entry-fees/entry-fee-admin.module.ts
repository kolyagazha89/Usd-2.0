import { Module } from '@nestjs/common';
import { EntryFeePartnerAdminController } from './entry-fee-partner-admin.controller';
import { EntryFeeAdminController } from './entry-fee-admin.controller';
import { EntryFeeAdminService } from './entry-fee-admin.service';

@Module({controllers:[EntryFeeAdminController,EntryFeePartnerAdminController],providers:[EntryFeeAdminService]})
export class EntryFeeAdminModule {}
