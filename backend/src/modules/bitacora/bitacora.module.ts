import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BitacoraController } from './bitacora.controller';
import { BitacoraService } from './bitacora.service';
import { BitacoraEntry } from '../../domain/entities/bitacora-entry.entity';

@Module({
    imports: [TypeOrmModule.forFeature([BitacoraEntry])],
    controllers: [BitacoraController],
    providers: [BitacoraService],
    exports: [BitacoraService],
})
export class BitacoraModule { }
