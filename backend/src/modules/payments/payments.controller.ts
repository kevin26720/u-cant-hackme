import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CreateMockCheckoutDto } from './dto/create-mock-checkout.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('payments/mock')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('plans')
  @ApiOperation({ summary: 'Listar planes disponibles (mock)' })
  getPlans() {
    return this.paymentsService.getPlans();
  }

  @Post('checkout')
  @ApiOperation({ summary: 'Crear un checkout simulado' })
  createCheckout(@CurrentUser('id') userId: string, @Body() dto: CreateMockCheckoutDto) {
    return this.paymentsService.createMockCheckout(userId, dto.planId);
  }

  @Post('checkout/:id/confirm')
  @ApiOperation({ summary: 'Confirmar un checkout simulado' })
  confirmCheckout(@CurrentUser('id') userId: string, @Param('id') checkoutId: string) {
    return this.paymentsService.confirmMockCheckout(userId, checkoutId);
  }

  @Get('history')
  @ApiOperation({ summary: 'Historial de pagos del usuario' })
  history(@CurrentUser('id') userId: string) {
    return this.paymentsService.myPayments(userId);
  }
}
