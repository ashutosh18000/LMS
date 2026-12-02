import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { AccrualMode } from '@prisma/client';
import { LeaveTypePolicyItemDto } from './leave-type-policy-item.dto';

export class CreateLeaveTypeDto {
  @IsString({ message: 'Leave type name must be a string' })
  @IsNotEmpty({ message: 'Leave type name is required' })
  name!: string;

  @IsBoolean({ message: 'paid must be a boolean' })
  paid!: boolean;

  @IsOptional()
  @Transform(({ value }) =>
    value === null || value === undefined || value === '' ? null : Number(value),
  )
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsNumber({}, { message: 'daysPerYear must be a number' })
  @Min(0, { message: 'daysPerYear must be at least 0' })
  daysPerYear?: number | null;

  @IsOptional()
  @Transform(({ value }) =>
    value === null || value === undefined || value === '' ? null : Number(value),
  )
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsNumber({}, { message: 'monthlyLimit must be a number' })
  @Min(0, { message: 'monthlyLimit must be at least 0' })
  monthlyLimit?: number | null;

  @IsBoolean({ message: 'deductsBalance must be a boolean' })
  deductsBalance!: boolean;

  @IsBoolean({ message: 'isWfh must be a boolean' })
  isWfh!: boolean;

  @IsBoolean({ message: 'halfDayAllowed must be a boolean' })
  halfDayAllowed!: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'minNoticeDays must be an integer' })
  @Min(0, { message: 'minNoticeDays cannot be negative' })
  @Max(60, { message: 'minNoticeDays cannot exceed 60' })
  minNoticeDays?: number = 0;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'carryForwardMax must be a number' })
  @Min(0, { message: 'carryForwardMax cannot be negative' })
  carryForwardMax?: number = 0;

  @IsOptional()
  @IsEnum(AccrualMode, {
    message: 'accrualMode must be upfront or monthly',
  })
  accrualMode?: AccrualMode = AccrualMode.upfront;

  @IsOptional()
  @IsArray({ message: 'policies must be an array' })
  @ValidateNested({ each: true })
  @Type(() => LeaveTypePolicyItemDto)
  policies?: LeaveTypePolicyItemDto[];
}
