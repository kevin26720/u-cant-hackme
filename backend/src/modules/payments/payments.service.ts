import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MockPayment, MockPaymentStatus } from '../../domain/entities/mock-payment.entity';
import { User } from '../../domain/entities/user.entity';

const PAYMENT_PLANS = {
  starter: { id: 'starter', credits: 200, amountUsd: 4.99 },
  pro: { id: 'pro', credits: 600, amountUsd: 9.99 },
  elite: { id: 'elite', credits: 1500, amountUsd: 19.99 },
} as const;

type PlanId = keyof typeof PAYMENT_PLANS;

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(MockPayment)
    private readonly paymentRepo: Repository<MockPayment>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  getPlans() {
    return Object.values(PAYMENT_PLANS);
  }

  async createMockCheckout(userId: string, planId: PlanId) {
    const plan = PAYMENT_PLANS[planId];
    if (!plan) throw new BadRequestException('Plan no valido');

    const payment = this.paymentRepo.create({
      user_id: userId,
      plan_id: plan.id,
      amount_usd: plan.amountUsd.toFixed(2),
      credits: plan.credits,
      status: MockPaymentStatus.PENDING,
      provider: 'mockpay',
    });

    const saved = await this.paymentRepo.save(payment);

    return {
      checkoutId: saved.id,
      provider: 'mockpay',
      amountUsd: saved.amount_usd,
      credits: saved.credits,
      status: saved.status,
      mockUrl: `/api/payments/mock/checkout/${saved.id}`,
      message: 'Checkout mock creado. Confirma con POST /api/payments/mock/checkout/:id/confirm',
    };
  }

  async confirmMockCheckout(userId: string, checkoutId: string) {
    const payment = await this.paymentRepo.findOne({ where: { id: checkoutId, user_id: userId } });
    if (!payment) throw new NotFoundException('Checkout no encontrado');

    if (payment.status === MockPaymentStatus.PAID) {
      return { message: 'Pago ya confirmado', paymentId: payment.id, creditsAdded: 0 };
    }

    payment.status = MockPaymentStatus.PAID;
    await this.paymentRepo.save(payment);

    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    user.box_credits = (user.box_credits ?? 0) + payment.credits;
    await this.userRepo.save(user);

    return {
      message: 'Pago mock confirmado y creditos recargados',
      paymentId: payment.id,
      creditsAdded: payment.credits,
      newBalance: user.box_credits,
    };
  }

  async myPayments(userId: string) {
    return this.paymentRepo.find({
      where: { user_id: userId },
      order: { created_at: 'DESC' },
    });
  }
}
