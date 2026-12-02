import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { EmploymentType } from '@prisma/client';

export class ChangeEmploymentTypeDto {
  @IsEnum(EmploymentType, {
    message: 'employmentType must be intern, probation, or permanent',
  })
  @IsNotEmpty({ message: 'employmentType is required' })
  employmentType!: EmploymentType;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Reason must be a string' })
  @MinLength(5, { message: 'Reason must be at least 5 characters long' })
  @IsNotEmpty({ message: 'Reason is required' })
  reason!: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsDateString({}, { message: 'probationEndDate must be a valid ISO date string' })
  probationEndDate?: string | null;
}
