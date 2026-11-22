import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateNoteDto, UpdateNoteDto } from './dto/note.dto';
import { CreateListDto, UpdateListDto } from './dto/create-list.dto';
import { NotesService } from './notes.service';

type AuthedRequest = { user: { id: string } };

@ApiTags('notes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.notesService.list(req.user.id);
  }

  @Get('lists')
  lists(@Req() req: AuthedRequest) {
    return this.notesService.lists(req.user.id);
  }

  @Post('lists')
  createList(@Req() req: AuthedRequest, @Body() dto: CreateListDto) {
    return this.notesService.createList(req.user.id, dto);
  }

  @Patch('lists/:id')
  updateList(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: UpdateListDto) {
    return this.notesService.updateList(req.user.id, id, dto);
  }

  @Delete('lists/:id')
  removeList(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.notesService.removeList(req.user.id, id);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() dto: CreateNoteDto) {
    return this.notesService.create(req.user.id, dto);
  }

  @Get(':id')
  get(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.notesService.get(req.user.id, id);
  }

  @Patch(':id')
  update(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: UpdateNoteDto) {
    return this.notesService.update(req.user.id, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.notesService.remove(req.user.id, id);
  }
}
