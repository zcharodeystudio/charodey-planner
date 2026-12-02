import { NAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from '@charodey/validation';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateProfileDto {
  @ApiProperty({ example: 'Карина' })
  @IsString({ message: 'Введите имя' })
  @MinLength(1, { message: 'Введите имя' })
  @MaxLength(NAME_MAX, { message: `Имя должно быть не длиннее ${NAME_MAX} символов` })
  name: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString({ message: 'Введите текущий пароль' })
  @MinLength(1, { message: 'Введите текущий пароль' })
  currentPassword: string;

  @ApiProperty()
  @IsString({ message: 'Введите новый пароль' })
  @MinLength(PASSWORD_MIN, { message: `Пароль должен быть не короче ${PASSWORD_MIN} символов` })
  @MaxLength(PASSWORD_MAX, { message: `Пароль должен быть не длиннее ${PASSWORD_MAX} символов` })
  nextPassword: string;
}

export class DeleteAccountDto {
  @ApiProperty()
  @IsString({ message: 'Введите пароль' })
  @MinLength(1, { message: 'Введите пароль' })
  password: string;
}
