import { IsOptional, IsUUID } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class QueryPlatformAuditLogsDto extends PaginationDto {
  @IsOptional()
  @IsUUID('4', { message: 'Organization ID must be a valid UUID' })
  orgId?: string;
}
