import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RedisStoreService } from "../../shared/cache/redis-store.service";
import { S3StorageService } from "../../shared/storage/s3-storage.service";

import { AuthModule } from "../auth/auth.module";
import { ExecutorEntity } from "../executors/entities/executor.entity";

import { UserEntity } from "./entities/user.entity";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, ExecutorEntity]), AuthModule],
  controllers: [UsersController],
  providers: [UsersService, RedisStoreService, S3StorageService],
  exports: [UsersService],
})
export class UsersModule {}
