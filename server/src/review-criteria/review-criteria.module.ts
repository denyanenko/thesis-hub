import { Module } from '@nestjs/common';
import { OrgUnitsModule } from '../org-units/org-units.module.js';
import { ReviewCriteriaController } from './review-criteria.controller.js';
import { ReviewCriteriaService } from './review-criteria.service.js';

@Module({
  imports: [OrgUnitsModule],
  controllers: [ReviewCriteriaController],
  providers: [ReviewCriteriaService],
  exports: [ReviewCriteriaService],
})
export class ReviewCriteriaModule {}
