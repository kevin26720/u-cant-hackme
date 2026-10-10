import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';

import { BitacoraService } from './bitacora.service';
import { BitacoraEntry, EntryType, PentestPhase } from '../../domain/entities/bitacora-entry.entity';

const repositoryMock = <T>() => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  remove: jest.fn(),
});

describe('BitacoraService', () => {
  let service: BitacoraService;
  let entryRepo: jest.Mocked<Repository<BitacoraEntry>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BitacoraService,
        {
          provide: getRepositoryToken(BitacoraEntry),
          useValue: repositoryMock<BitacoraEntry>(),
        },
      ],
    }).compile();

    service = module.get(BitacoraService);
    entryRepo = module.get(getRepositoryToken(BitacoraEntry));
  });

  afterEach(() => jest.clearAllMocks());

  it('creates entry with secure defaults', async () => {
    const created = {
      id: 'e1',
      user_id: 'u1',
      title: 'test',
      content: 'content',
      entry_type: EntryType.NOTE,
      phase: PentestPhase.RECONNAISSANCE,
      tools_used: [],
      commands_executed: [],
    } as Partial<BitacoraEntry> as BitacoraEntry;

    entryRepo.create.mockReturnValue(created);
    entryRepo.save.mockResolvedValue(created);

    const result = await service.createEntry('u1', {
      title: 'test',
      content: 'content',
    });

    expect(entryRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'u1',
      entry_type: EntryType.NOTE,
      phase: PentestPhase.RECONNAISSANCE,
      tools_used: [],
      commands_executed: [],
    }));
    expect(result).toEqual(created);
  });

  it('enforces ownership when reading entry', async () => {
    entryRepo.findOne.mockResolvedValue(null);

    await expect(service.getEntry('u1', 'entry-x')).rejects.toThrow(NotFoundException);
    expect(entryRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'entry-x', user_id: 'u1' },
      relations: ['lab_template'],
    });
  });

  it('enforces ownership when deleting entry', async () => {
    const owned = { id: 'e2', user_id: 'u1' } as BitacoraEntry;
    entryRepo.findOne.mockResolvedValue(owned);
    entryRepo.remove.mockResolvedValue(owned);

    await service.deleteEntry('u1', 'e2');

    expect(entryRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'e2', user_id: 'u1' },
      relations: ['lab_template'],
    });
    expect(entryRepo.remove).toHaveBeenCalledWith(owned);
  });
});
