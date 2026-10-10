/**
 * labs.service.spec.ts — Unit tests for LabsService (Actividad B-18)
 *
 * All external dependencies (TypeORM repositories, DockerService, VpnService)
 * are replaced with Jest mocks so tests run without Docker or a database.
 */

import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, ObjectLiteral } from 'typeorm';

import { LabsService } from './labs.service';
import { LabTemplate } from '../../domain/entities/lab-template.entity';
import {
  LabInstance,
  LabStatus,
} from '../../domain/entities/lab-instance.entity';
import { DockerService } from '../../infrastructure/docker/docker.service';
import { VpnService } from '../../infrastructure/vpn/vpn.service';
import { UserFlag } from '../../domain/entities/user-flag.entity';
import { UserLabUnlock } from '../../domain/entities/user-lab-unlock.entity';
import { User } from '../../domain/entities/user.entity';

// ── Mock factories ─────────────────────────────────────────────────────────────

const mockTemplate = (): Partial<LabTemplate> => ({
  id: 'tmpl-1',
  name: 'SQL Injection',
  docker_image: 'ctf/sql-injection:latest',
  docker_context: undefined,
  difficulty: 'easy' as any,
  is_active: true,
  ports: '80',
  cpu_limit: 0.5,
  memory_limit: '128m',
  max_time_minutes: 45,
  flags: [],
});

const mockInstance = (overrides: Partial<LabInstance> = {}): LabInstance =>
  ({
    id: 'inst-1',
    user_id: 'user-1',
    template_id: 'tmpl-1',
    container_id: 'container-abc',
    network_id: 'net-abc',
    status: LabStatus.RUNNING,
    vpn_ip: '172.20.0.2',
    host_port: 32768,
    expires_at: new Date(Date.now() + 3_600_000),
    started_at: new Date(),
    template: mockTemplate() as LabTemplate,
    ...overrides,
  } as LabInstance);

// ── Repository mock helper ─────────────────────────────────────────────────────

const repositoryMock = <T extends ObjectLiteral>(): jest.Mocked<Partial<Repository<T>>> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
});

// ── DockerService mock ─────────────────────────────────────────────────────────

const dockerServiceMock = {
  createNetwork: jest.fn().mockResolvedValue('net-abc'),
  createContainer: jest.fn().mockResolvedValue({
    containerId: 'container-abc',
    ipAddress: '172.20.0.2',
    hostPort: 32768,
  }),
  removeContainer: jest.fn().mockResolvedValue(undefined),
  removeNetwork: jest.fn().mockResolvedValue(undefined),
  imageExists: jest.fn().mockResolvedValue(true),
  pullImage: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue(['2024-01-01T00:00:00Z Hello from container']),
};

// ── VpnService mock ────────────────────────────────────────────────────────────

const vpnServiceMock = {
  connectNetworkToVpn: jest.fn().mockResolvedValue(undefined),
  disconnectNetworkFromVpn: jest.fn().mockResolvedValue(undefined),
};

// ═══════════════════════════════════════════════════════════════════════════════

describe('LabsService', () => {
  let service: LabsService;
  let templateRepo: jest.Mocked<Repository<LabTemplate>>;
  let instanceRepo: jest.Mocked<Repository<LabInstance>>;
  let userFlagRepo: jest.Mocked<Repository<UserFlag>>;
  let unlockRepo: jest.Mocked<Repository<UserLabUnlock>>;
  let userRepo: jest.Mocked<Repository<User>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LabsService,
        {
          provide: getRepositoryToken(LabTemplate),
          useValue: repositoryMock<LabTemplate>(),
        },
        {
          provide: getRepositoryToken(LabInstance),
          useValue: repositoryMock<LabInstance>(),
        },
        {
          provide: getRepositoryToken(UserFlag),
          useValue: repositoryMock<UserFlag>(),
        },
        {
          provide: getRepositoryToken(UserLabUnlock),
          useValue: repositoryMock<UserLabUnlock>(),
        },
        {
          provide: getRepositoryToken(User),
          useValue: repositoryMock<User>(),
        },
        { provide: DockerService, useValue: dockerServiceMock },
        { provide: VpnService, useValue: vpnServiceMock },
      ],
    }).compile();

    service = module.get<LabsService>(LabsService);
    templateRepo = module.get(getRepositoryToken(LabTemplate));
    instanceRepo = module.get(getRepositoryToken(LabInstance));
    userFlagRepo = module.get(getRepositoryToken(UserFlag));
    unlockRepo = module.get(getRepositoryToken(UserLabUnlock));
    userRepo = module.get(getRepositoryToken(User));
  });

  afterEach(() => jest.clearAllMocks());

  // ── getTemplates ─────────────────────────────────────────────────────────────

  describe('getTemplates()', () => {
    it('returns all active templates ordered by difficulty', async () => {
      const templates = [mockTemplate()];
      templateRepo.find.mockResolvedValue(templates as LabTemplate[]);

      const result = await service.getTemplates();

      expect(result).toEqual(templates);
      expect(templateRepo.find).toHaveBeenCalledWith({
        where: { is_active: true },
        order: { difficulty: 'ASC' },
      });
    });
  });

  // ── getTemplate ───────────────────────────────────────────────────────────────

  describe('getTemplate()', () => {
    it('returns a single template by id', async () => {
      const tmpl = mockTemplate() as LabTemplate;
      templateRepo.findOne.mockResolvedValue(tmpl);

      const result = await service.getTemplate('tmpl-1');
      expect(result).toEqual(tmpl);
    });

    it('throws NotFoundException when template does not exist', async () => {
      templateRepo.findOne.mockResolvedValue(null);

      await expect(service.getTemplate('not-exist')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── startLab ─────────────────────────────────────────────────────────────────

  describe('startLab()', () => {
    it('creates a network + container and saves the instance', async () => {
      const tmpl = mockTemplate() as LabTemplate;
      templateRepo.findOne.mockResolvedValue(tmpl);
      templateRepo.find.mockResolvedValue([tmpl]);
      unlockRepo.find.mockResolvedValue([] as UserLabUnlock[]);
      // No existing active instance
      instanceRepo.findOne.mockResolvedValueOnce(null);
      const savedInstance = mockInstance();
      instanceRepo.create.mockReturnValue(savedInstance);
      instanceRepo.save.mockResolvedValue(savedInstance);

      const result = await service.startLab('user-1', 'tmpl-1');

      expect(dockerServiceMock.createNetwork).toHaveBeenCalledWith(
        expect.stringMatching(/^lab_net_user-1_/),
      );
      expect(dockerServiceMock.createContainer).toHaveBeenCalledWith(
        expect.objectContaining({ image: 'ctf/sql-injection:latest' }),
      );
      expect(vpnServiceMock.connectNetworkToVpn).toHaveBeenCalled();
      expect(result).toEqual(savedInstance);
    });

    it('throws BadRequestException when user already has an active instance', async () => {
      templateRepo.findOne.mockResolvedValue(mockTemplate() as LabTemplate);
      // Simulate existing running instance
      instanceRepo.findOne.mockResolvedValueOnce(mockInstance());

      await expect(service.startLab('user-1', 'tmpl-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('throws NotFoundException when template does not exist', async () => {
      templateRepo.findOne.mockResolvedValue(null);

      await expect(service.startLab('user-1', 'not-exist')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── stopLab ───────────────────────────────────────────────────────────────────

  describe('stopLab()', () => {
    it('removes container and network, sets status to STOPPED', async () => {
      instanceRepo.findOne.mockResolvedValue(mockInstance());
      instanceRepo.save.mockResolvedValue(mockInstance({ status: LabStatus.STOPPED }));

      const result = await service.stopLab('user-1', 'inst-1');

      expect(dockerServiceMock.removeContainer).toHaveBeenCalledWith('container-abc');
      expect(vpnServiceMock.disconnectNetworkFromVpn).toHaveBeenCalledWith('net-abc');
      expect(dockerServiceMock.removeNetwork).toHaveBeenCalledWith('net-abc');
      expect(result).toEqual({ message: 'Lab stopped' });
    });

    it('throws NotFoundException when instance not found for that user', async () => {
      instanceRepo.findOne.mockResolvedValue(null);

      await expect(service.stopLab('user-1', 'bad-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── getActiveInstance ─────────────────────────────────────────────────────────

  describe('getActiveInstance()', () => {
    it('returns the running instance for the user', async () => {
      const instance = mockInstance();
      instanceRepo.findOne.mockResolvedValue(instance);

      const result = await service.getActiveInstance('user-1');
      expect(result).toEqual(instance);
    });

    it('returns null when there is no active instance', async () => {
      instanceRepo.findOne.mockResolvedValue(null);
      const result = await service.getActiveInstance('user-1');
      expect(result).toBeNull();
    });
  });

  // ── getContainerLogs ──────────────────────────────────────────────────────────

  describe('getContainerLogs()', () => {
    it('returns log lines for a running instance owned by the user', async () => {
      instanceRepo.findOne.mockResolvedValue(mockInstance());
      dockerServiceMock.getLogs.mockResolvedValue([
        '2024-01-01T00:00:00Z server started',
        '2024-01-01T00:00:01Z request received',
      ]);

      const result = await service.getContainerLogs('user-1', 'inst-1');

      expect(result.lines).toHaveLength(2);
      expect(result.instanceId).toBe('inst-1');
      expect(result.containerId).toBe('container-abc');
      expect(dockerServiceMock.getLogs).toHaveBeenCalledWith('container-abc', 200);
    });

    it('throws NotFoundException when instance belongs to another user', async () => {
      instanceRepo.findOne.mockResolvedValue(null);

      await expect(
        service.getContainerLogs('user-2', 'inst-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when instance status is not readable', async () => {
      instanceRepo.findOne.mockResolvedValue(
        mockInstance({ status: LabStatus.EXPIRED }),
      );

      await expect(
        service.getContainerLogs('user-1', 'inst-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('respects custom tail parameter', async () => {
      instanceRepo.findOne.mockResolvedValue(mockInstance());
      dockerServiceMock.getLogs.mockResolvedValue([]);

      await service.getContainerLogs('user-1', 'inst-1', 50);

      expect(dockerServiceMock.getLogs).toHaveBeenCalledWith('container-abc', 50);
    });
  });

  // ── handleExpiredInstances (cron) ─────────────────────────────────────────────

  describe('handleExpiredInstances()', () => {
    it('destroys each expired instance', async () => {
      const expired = [
        mockInstance({ id: 'inst-exp-1' }),
        mockInstance({ id: 'inst-exp-2' }),
      ];
      instanceRepo.find.mockResolvedValue(expired);
      instanceRepo.save.mockResolvedValue(expired[0]);

      await service.handleExpiredInstances();

      expect(dockerServiceMock.removeContainer).toHaveBeenCalledTimes(2);
      expect(vpnServiceMock.disconnectNetworkFromVpn).toHaveBeenCalledTimes(2);
    });

    it('does nothing when there are no expired instances', async () => {
      instanceRepo.find.mockResolvedValue([]);

      await service.handleExpiredInstances();

      expect(dockerServiceMock.removeContainer).not.toHaveBeenCalled();
    });
  });
});
