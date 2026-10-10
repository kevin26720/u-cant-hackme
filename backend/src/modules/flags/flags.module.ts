import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Flag } from '../../domain/entities/flag.entity';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import { FlagsService } from './flags.service';
import { FlagsController } from './flags.controller';
import { BitacoraModule } from '../bitacora/bitacora.module';

@Module({
  imports: [TypeOrmModule.forFeature([Flag, UserFlag]), BitacoraModule],
  providers: [FlagsService],
  controllers: [FlagsController],
  exports: [FlagsService],
})
export class FlagsModule {}
