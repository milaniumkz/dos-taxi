import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, In, Repository } from "typeorm";
import { UserRole } from "@dos/shared-types";
import { RedisStoreService } from "../../shared/cache/redis-store.service";
import { S3StorageService } from "../../shared/storage/s3-storage.service";
import { ExecutorDocumentEntity } from "../executors/entities/executor-document.entity";
import { ExecutorLocationEntity } from "../executors/entities/executor-location.entity";
import { NotificationDeviceTokenEntity } from "../notifications/entities/notification-device-token.entity";
import { PaymentCardEntity } from "../payments/entities/payment-card.entity";
import { OrderChatMessageEntity } from "../orders/entities/order-chat-message.entity";

import { ExecutorEntity } from "../executors/entities/executor.entity";

import { UpdateProfileDto } from "./dto/update-profile.dto";
import { UserEntity } from "./entities/user.entity";

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
    @InjectRepository(ExecutorEntity)
    private readonly executorsRepository: Repository<ExecutorEntity>,
    private readonly dataSource: DataSource,
    private readonly redis: RedisStoreService,
    private readonly storage: S3StorageService,
  ) {}

  async getProfile(userId: string): Promise<UserEntity> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "User profile not found",
      });
    }

    return user;
  }

  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<UserEntity> {
    const user = await this.getProfile(userId);
    const updated = this.usersRepository.merge(user, dto);
    return this.usersRepository.save(updated);
  }

  async deleteProfile(userId: string): Promise<void> {
    await this.getProfile(userId);
    const executors = await this.executorsRepository.find({
      where: { userId },
    });
    const ids = executors.map((executor) => executor.id);
    const documents = ids.length
      ? await this.dataSource
          .getRepository(ExecutorDocumentEntity)
          .find({ where: { executorId: In(ids) } })
      : [];
    // Delete object contents first; retain their database references for retry on failure.
    for (const document of documents) {
      await this.storage.deleteExecutorDocument(
        document.executorId,
        document.fileUrl,
      );
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        UserEntity,
        { id: userId },
        {
          phone: `deleted_${userId.replace(/-/g, "").slice(0, 12)}`,
          name: null,
          firstName: null,
          lastName: null,
          middleName: null,
          isBlocked: true,
        },
      );
      await manager.update(
        ExecutorEntity,
        { userId },
        {
          isOnline: false,
          verificationStatus: "deleted",
          vehicleMake: null,
          vehicleModel: null,
          vehicleYear: null,
          vehicleColor: null,
          vehiclePlate: null,
        },
      );
      await manager.delete(NotificationDeviceTokenEntity, { userId });
      await manager.delete(PaymentCardEntity, { userId });
      await manager.delete(OrderChatMessageEntity, { senderUserId: userId });
      if (ids.length) {
        await manager.delete(ExecutorDocumentEntity, { executorId: In(ids) });
        await manager.delete(ExecutorLocationEntity, { executorId: In(ids) });
      }
    });
    for (const role of Object.values(UserRole)) {
      await this.redis.delete(`auth:refresh:${userId}:${role}`);
    }
    for (const id of ids) await this.redis.delete(`executor:location:${id}`);
  }
}
