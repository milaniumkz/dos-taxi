import { DataSource, Repository } from "typeorm";
import { RedisStoreService } from "../../src/shared/cache/redis-store.service";
import { S3StorageService } from "../../src/shared/storage/s3-storage.service";
import { PaymentCardEntity } from "../../src/modules/payments/entities/payment-card.entity";
import { NotificationDeviceTokenEntity } from "../../src/modules/notifications/entities/notification-device-token.entity";

import { ExecutorEntity } from "../../src/modules/executors/entities/executor.entity";
import { UserEntity } from "../../src/modules/users/entities/user.entity";
import { UsersService } from "../../src/modules/users/users.service";

describe("UsersService", () => {
  let usersService: UsersService;
  let usersRepository: jest.Mocked<Repository<UserEntity>>;
  let executorsRepository: jest.Mocked<Repository<ExecutorEntity>>;
  const manager = { update: jest.fn(), delete: jest.fn() };
  const documents = { find: jest.fn() };
  const redis = { delete: jest.fn() };
  const storage = { deleteExecutorDocument: jest.fn() };
  const dataSource = {
    transaction: jest.fn(async (callback) => callback(manager)),
    getRepository: jest.fn(() => documents),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    usersRepository = {
      findOne: jest.fn(),
      merge: jest.fn((entity, dto) => ({ ...entity, ...dto })),
      save: jest.fn(async (entity) => entity),
    } as unknown as jest.Mocked<Repository<UserEntity>>;
    executorsRepository = {
      update: jest.fn(),
      find: jest.fn(async () => [{ id: "driver-1" }]),
    } as unknown as jest.Mocked<Repository<ExecutorEntity>>;

    usersService = new UsersService(
      usersRepository,
      executorsRepository,
      dataSource as unknown as DataSource,
      redis as unknown as RedisStoreService,
      storage as unknown as S3StorageService,
    );
    documents.find.mockResolvedValue([]);
  });

  it("permanently anonymizes identity and vehicle, removes cards/push tokens and revokes both roles", async () => {
    usersRepository.findOne.mockResolvedValue({ id: "user-1" } as UserEntity);
    documents.find.mockResolvedValue([
      { executorId: "driver-1", fileUrl: "stored-document" },
    ]);
    await usersService.deleteProfile("user-1");
    expect(storage.deleteExecutorDocument).toHaveBeenCalledWith(
      "driver-1",
      "stored-document",
    );
    expect(manager.update).toHaveBeenCalledWith(
      UserEntity,
      { id: "user-1" },
      expect.objectContaining({
        name: null,
        firstName: null,
        lastName: null,
        middleName: null,
        isBlocked: true,
      }),
    );
    expect(manager.update).toHaveBeenCalledWith(
      ExecutorEntity,
      { userId: "user-1" },
      expect.objectContaining({
        vehiclePlate: null,
        verificationStatus: "deleted",
        isOnline: false,
      }),
    );
    expect(manager.delete).toHaveBeenCalledWith(PaymentCardEntity, {
      userId: "user-1",
    });
    expect(manager.delete).toHaveBeenCalledWith(NotificationDeviceTokenEntity, {
      userId: "user-1",
    });
    expect(redis.delete).toHaveBeenCalledWith("auth:refresh:user-1:client");
    expect(redis.delete).toHaveBeenCalledWith("auth:refresh:user-1:executor");
    expect(redis.delete).toHaveBeenCalledWith("executor:location:driver-1");
  });

  it("does not confirm deletion or discard document references when storage fails", async () => {
    usersRepository.findOne.mockResolvedValue({ id: "user-1" } as UserEntity);
    documents.find.mockResolvedValue([
      { executorId: "driver-1", fileUrl: "stored-document" },
    ]);
    storage.deleteExecutorDocument.mockRejectedValueOnce(
      new Error("storage unavailable"),
    );
    await expect(usersService.deleteProfile("user-1")).rejects.toThrow(
      "storage unavailable",
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it("returns profile when user exists", async () => {
    usersRepository.findOne.mockResolvedValue({
      id: "user-1",
      phone: "+77010000000",
    } as UserEntity);

    const result = await usersService.getProfile("user-1");

    expect(result.id).toBe("user-1");
  });

  it("updates profile fields", async () => {
    usersRepository.findOne.mockResolvedValue({
      id: "user-1",
      phone: "+77010000000",
      name: "Old name",
    } as UserEntity);

    const result = await usersService.updateProfile("user-1", {
      name: "New name",
      preferredLanguage: "kk",
    });

    expect(usersRepository.merge).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      expect.objectContaining({
        name: "New name",
        preferredLanguage: "kk",
      }),
    );
    expect(result.name).toBe("New name");
  });
});
