import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ReplaceOwnerDto {
  @IsUUID('4', { message: 'New owner user ID must be a valid UUID' })
  @IsNotEmpty({ message: 'New owner user ID is required' })
  newOwnerUserId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Reason must be a string' })
  @IsNotEmpty({ message: 'Reason is required' })
  @MinLength(5, { message: 'Reason must be at least 5 characters long' })
  @MaxLength(500, { message: 'Reason must be at most 500 characters long' })
  reason!: string;
}
