import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CreateNoteDto, UpdateNoteDto } from './dto/note.dto';
import { CreateListDto, UpdateListDto } from './dto/create-list.dto';
import { Note } from './note.schema';
import { NoteList } from './note-list.schema';

const DEFAULT_COLOR = '#FFF6D8';

@Injectable()
export class NotesService {
  constructor(
    @InjectModel(Note.name) private readonly noteModel: Model<Note>,
    @InjectModel(NoteList.name) private readonly listModel: Model<NoteList>,
  ) {}

  async list(userId: string) {
    const notes = await this.noteModel.find({ userId }).sort({ pinned: -1, updatedAt: -1 }).exec();
    return notes.map((note) => this.toView(note));
  }

  async get(userId: string, id: string) {
    this.assertId(id);
    const note = await this.noteModel.findOne({ _id: id, userId }).exec();
    if (!note) throw new NotFoundException('Заметка не найдена');
    return this.toView(note);
  }

  async create(userId: string, dto: CreateNoteDto) {
    const note = await this.noteModel.create({
      userId,
      title: dto.title?.trim() ?? '',
      body: dto.body ?? '',
      color: dto.color ?? DEFAULT_COLOR,
      pinned: dto.pinned ?? false,
      blocks: parseBlocks(dto.blocksJson),
      listId: dto.listId || dto.listIds?.[0] || null,
      listIds: (dto.listIds ?? []).slice(0, 20),
    });
    return this.toView(note);
  }

  async update(userId: string, id: string, dto: UpdateNoteDto) {
    this.assertId(id);
    const $set: Record<string, string | boolean | null | string[] | Record<string, unknown>[]> = {};
    if (dto.title !== undefined) $set.title = dto.title.trim();
    if (dto.body !== undefined) $set.body = dto.body;
    if (dto.color !== undefined) $set.color = dto.color;
    if (dto.pinned !== undefined) $set.pinned = dto.pinned;
    if (dto.blocksJson !== undefined) $set.blocks = parseBlocks(dto.blocksJson);
    if (dto.listIds !== undefined) {
      const listIds = dto.listIds.slice(0, 20);
      $set.listIds = listIds;
      $set.listId = listIds[0] ?? null;
    } else if (dto.listId !== undefined) $set.listId = dto.listId || null;
    const note = await this.noteModel.findOneAndUpdate({ _id: id, userId }, { $set }, { returnDocument: 'after' }).exec();
    if (!note) throw new NotFoundException('Заметка не найдена');
    return this.toView(note);
  }

  async remove(userId: string, id: string) {
    this.assertId(id);
    const note = await this.noteModel.findOneAndDelete({ _id: id, userId }).exec();
    if (!note) throw new NotFoundException('Заметка не найдена');
    return { ok: true };
  }

  async lists(userId: string) {
    const lists = await this.listModel.find({ userId }).sort({ position: 1, createdAt: 1 }).exec();
    return lists.map((list) => ({ id: list.id, name: list.name, color: list.color, position: list.position ?? 0 }));
  }

  async createList(userId: string, dto: CreateListDto) {
    const count = await this.listModel.countDocuments({ userId }).exec();
    const list = await this.listModel.create({ userId, name: dto.name.trim(), color: dto.color, position: count });
    return { id: list.id, name: list.name, color: list.color, position: list.position ?? 0 };
  }

  async updateList(userId: string, id: string, dto: UpdateListDto) {
    this.assertId(id);
    const $set: Record<string, string | number> = {};
    if (dto.name !== undefined) $set.name = dto.name.trim();
    if (dto.color !== undefined) $set.color = dto.color;
    if (dto.position !== undefined) $set.position = dto.position;
    const list = await this.listModel.findOneAndUpdate({ _id: id, userId }, { $set }, { returnDocument: 'after' }).exec();
    if (!list) throw new NotFoundException('Список не найден');
    return { id: list.id, name: list.name, color: list.color, position: list.position ?? 0 };
  }

  async removeList(userId: string, id: string) {
    this.assertId(id);
    const list = await this.listModel.findOneAndDelete({ _id: id, userId }).exec();
    if (!list) throw new NotFoundException('Список не найден');
    await this.noteModel.updateMany({ userId, listId: id }, { $set: { listId: null } }).exec();
    await this.noteModel.updateMany({ userId, listIds: id }, { $pull: { listIds: id } }).exec();
    return { ok: true };
  }

  private assertId(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Некорректный id');
  }

  private toView(note: Note & { id: string; updatedAt?: Date }) {
    return {
      id: note.id,
      title: note.title,
      body: note.body,
      color: note.color,
      pinned: note.pinned,
      blocks: Array.isArray(note.blocks) ? note.blocks : [],
      listId: note.listId ?? null,
      listIds: note.listIds?.length ? note.listIds : note.listId ? [note.listId] : [],
      updatedAt: note.updatedAt?.toISOString() ?? new Date().toISOString(),
    };
  }
}

const TEXT_COLORS = new Set(['#3A2614', '#BE185D', '#DC2626', '#C2410C', '#15803D', '#1D4ED8', '#7C3AED']);
const FILL_COLORS = new Set(['#FDE68A', '#FBCFE8', '#BBF7D0', '#BFDBFE', '#FED7AA', '#E9D5FF']);

function knownPaint(value: unknown, allowed: Set<string>) {
  if (typeof value !== 'string') return undefined;
  const hex = value.toUpperCase();
  if (allowed.has(hex) || /^#[0-9A-F]{6}$/.test(hex)) return hex;
  return undefined;
}

function parseStyle(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as Record<string, unknown>;
  const size: '12' | '14' | '16' | '18' | '20' | '22' | '24' | '28' | '32' | '36' | '48' | undefined =
    source.size === 's' || source.size === '14' ? '14' : source.size === 'l' || source.size === '22' ? '22' : source.size === '12' ? '12' : source.size === '18' ? '18' : source.size === '20' ? '20' : source.size === '24' ? '24' : source.size === '28' ? '28' : source.size === '32' ? '32' : source.size === '36' ? '36' : source.size === '48' ? '48' : source.size === 'm' || source.size === '16' ? '16' : undefined;
  const font: 'sans' | 'serif' | 'times' | 'script' | 'mono' | undefined =
    source.font === 'sans' || source.font === 'serif' || source.font === 'times' || source.font === 'script' || source.font === 'mono' ? source.font : undefined;
  const color = knownPaint(source.color, TEXT_COLORS);
  const fill = knownPaint(source.fill, FILL_COLORS);
  const style = {
    bold: source.bold === true,
    italic: source.italic === true,
    underline: source.underline === true,
    ...(size ? { size } : {}),
    ...(font ? { font } : {}),
    ...(color ? { color } : {}),
    ...(fill ? { fill } : {}),
  };
  if (!style.bold && !style.italic && !style.underline && !size && !font && !color && !fill) return undefined;
  return style;
}

function parseSpans(value: unknown) {
  if (!Array.isArray(value)) return [];
  const spans: { text: string; bold?: boolean; italic?: boolean; underline?: boolean; size?: '12' | '14' | '16' | '18' | '20' | '22' | '24' | '28' | '32' | '36' | '48'; font?: 'sans' | 'serif' | 'times' | 'script' | 'mono'; color?: string; fill?: string }[] = [];
  let total = 0;
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const source = item as Record<string, unknown>;
    const text = typeof source.text === 'string' ? source.text : '';
    if (!text) continue;
    const room = 10_000 - total;
    if (room <= 0) break;
    const slice = text.slice(0, room);
    total += slice.length;
    const style = parseStyle(source);
    spans.push({ text: slice, ...(style ?? {}) });
  }
  return spans.slice(0, 400);
}

function parseBlocks(raw?: string) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 80).flatMap((block) => {
      if (!block || typeof block !== 'object') return [];
      const source = block as Record<string, unknown>;
      const id = typeof source.id === 'string' ? source.id.slice(0, 40) : '';
      const type = typeof source.type === 'string' ? source.type : '';
      if (!id || !['heading', 'text', 'bullet', 'number', 'todo', 'table', 'divider', 'spacer'].includes(type)) return [];
      const items = Array.isArray(source.items)
        ? source.items.slice(0, 40).flatMap((item) => {
            if (!item || typeof item !== 'object') return [];
            const entry = item as Record<string, unknown>;
            const itemId = typeof entry.id === 'string' ? entry.id.slice(0, 40) : '';
            if (!itemId) return [];
            return [{ id: itemId, text: typeof entry.text === 'string' ? entry.text.slice(0, 2_000) : '', done: Boolean(entry.done) }];
          })
        : [];
      const columns = Array.isArray(source.columns) ? source.columns.filter((column) => typeof column === 'string').slice(0, 8).map((column) => column.slice(0, 80)) : [];
      const rows = Array.isArray(source.rows)
        ? source.rows.slice(0, 30).map((row) => (Array.isArray(row) ? row.filter((cell) => typeof cell === 'string').slice(0, 8).map((cell) => cell.slice(0, 200)) : []))
        : [];
      const spans = parseSpans(source.spans);
      const text = spans.length ? spans.map((span) => span.text).join('').slice(0, 10_000) : typeof source.text === 'string' ? source.text.slice(0, 10_000) : '';
      const style = spans.length ? undefined : parseStyle(source.style);
      return [{ id, type, text, items, columns, rows, ...(spans.length ? { spans } : {}), ...(style ? { style } : {}) }];
    });
  } catch {
    return [];
  }
}
