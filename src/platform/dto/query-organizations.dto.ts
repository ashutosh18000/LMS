import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { OrgStatus } from '@prisma/client';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class QueryOrganizationsDto extends PaginationDto {
  @IsOptional()
  @IsEnum(OrgStatus, { message: 'Status must be active or suspended' })
  status?: OrgStatus;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Search query must be a string' })
  search?: string;
}
