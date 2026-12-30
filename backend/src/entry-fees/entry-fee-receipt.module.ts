import {Module} from '@nestjs/common';
import {EntryFeeReceiptController} from './entry-fee-receipt.controller';
import {EntryFeeReceiptService} from './entry-fee-receipt.service';
@Module({controllers:[EntryFeeReceiptController],providers:[EntryFeeReceiptService]})
export class EntryFeeReceiptModule {}
