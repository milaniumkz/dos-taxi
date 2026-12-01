import { randomUUID } from "node:crypto";
import { Currency, ExecutorType, UserRole } from "@dos/shared-types";
import { ConfigService } from "@nestjs/config";
import { DataSource } from "typeorm";
import { databaseEntities } from "../../src/database/entities";
import { RedisStoreService } from "../../src/shared/cache/redis-store.service";
import { S3StorageService } from "../../src/shared/storage/s3-storage.service";
import { JwtStrategy } from "../../src/modules/auth/strategies/jwt.strategy";
import { UserEntity } from "../../src/modules/users/entities/user.entity";
import { UsersService } from "../../src/modules/users/users.service";
import { ExecutorEntity } from "../../src/modules/executors/entities/executor.entity";
import { ExecutorDocumentEntity } from "../../src/modules/executors/entities/executor-document.entity";
import { NotificationDeviceTokenEntity } from "../../src/modules/notifications/entities/notification-device-token.entity";
import { PaymentCardEntity } from "../../src/modules/payments/entities/payment-card.entity";

describe("permanent account deletion", () => {
  const schema = `delete_test_${randomUUID().replace(/-/g, "")}`;
  let db: DataSource;

  beforeAll(async () => {
    const url =
      process.env.PROMO_TEST_DATABASE_URL ??
      "postgresql://platform:platform@localhost:5432/platform_test";
    if (!new URL(url).pathname.endsWith("_test"))
      throw new Error("Test DB only");
    db = new DataSource({
      type: "postgres",
      url,
      schema,
      entities: databaseEntities,
      extra: { options: `-c search_path=${schema},public` },
    });
    await db.initialize();
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it("erases driver identity/documents/cards, rejects the old access token and permits a new account with the same phone", async () => {
    const users = db.getRepository(UserEntity);
    const executors = db.getRepository(ExecutorEntity);
    const user = await users.save(
      users.create({
        phone: "+77009990001",
        name: "Personal Name",
        firstName: "Personal",
        lastName: "Name",
        middleName: "Middle",
        preferredCurrency: Currency.KZT,
      }),
    );
    const driver = await executors.save(
      executors.create({
        userId: user.id,
        executorType: ExecutorType.DRIVER,
        vehiclePlate: "123ABC",
        vehicleMake: "Hyundai",
        verificationStatus: "verified",
      }),
    );
    await db
      .getRepository(ExecutorDocumentEntity)
      .save({
        executorId: driver.id,
        documentType: "license",
        fileName: "license.jpg",
        fileUrl: "document-object",
      });
    await db
      .getRepository(NotificationDeviceTokenEntity)
      .save({ userId: user.id, token: "personal-push-token" });
    await db
      .getRepository(PaymentCardEntity)
      .save({
        userId: user.id,
        provider: "stub",
        providerCardId: "personal-card",
        last4: "1111",
        brand: "test",
      });
    const redis = new RedisStoreService(new ConfigService());
    await redis.set(`auth:refresh:${user.id}:executor`, "old-refresh");
    const storage = { deleteExecutorDocument: jest.fn(async () => undefined) };
    const service = new UsersService(
      users,
      executors,
      db,
      redis,
      storage as unknown as S3StorageService,
    );
    const strategy = new JwtStrategy(
      new ConfigService({ JWT_SECRET: "test-only" }),
      users,
    );
    const identity = {
      sub: user.id,
      phone: user.phone,
      role: UserRole.EXECUTOR,
    };
    await expect(strategy.validate(identity)).resolves.toEqual(identity);

    await service.deleteProfile(user.id);

    expect(storage.deleteExecutorDocument).toHaveBeenCalledWith(
      driver.id,
      "document-object",
    );
    expect(await users.findOneByOrFail({ id: user.id })).toMatchObject({
      name: null,
      firstName: null,
      lastName: null,
      middleName: null,
      isBlocked: true,
    });
    expect(await executors.findOneByOrFail({ id: driver.id })).toMatchObject({
      vehiclePlate: null,
      vehicleMake: null,
      isOnline: false,
      verificationStatus: "deleted",
    });
    expect(
      await db
        .getRepository(ExecutorDocumentEntity)
        .countBy({ executorId: driver.id }),
    ).toBe(0);
    expect(
      await db
        .getRepository(NotificationDeviceTokenEntity)
        .countBy({ userId: user.id }),
    ).toBe(0);
    expect(
      await db.getRepository(PaymentCardEntity).countBy({ userId: user.id }),
    ).toBe(0);
    expect(await redis.get(`auth:refresh:${user.id}:executor`)).toBeNull();
    await expect(strategy.validate(identity)).rejects.toThrow();
    const replacement = await users.save(users.create({ phone: user.phone }));
    expect(replacement.id).not.toBe(user.id);
    await redis.onModuleDestroy();
  });
});
