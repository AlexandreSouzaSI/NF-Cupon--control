import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    Patch,
    Post,
    Put,
    Req,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { StoreModule, UserRole } from '@prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminMasterGuard } from '../auth/admin-master.guard';
import { CreateStoreDto } from './dto/create-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { UpdateStoreModulesDto } from './dto/update-store-modules.dto';
import { StoresService } from './stores.service';
import { LinkUserStoreDto } from './dto/link-user-store.dto';
import { SaveMeepCredentialDto } from './dto/save-meep-credential.dto';
import { ALL_STORE_MODULES, MODULE_LABELS } from '../common/store-module-labels';

@Controller('stores')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StoresController {
    constructor(private storesService: StoresService) { }

    @Post()
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO)
    async create(@Body() body: CreateStoreDto, @Req() req: any) {
        // Admin Master não tem empresaId próprio — a empresa-alvo é a da
        // loja que ele tem ativa no seletor do topo (activeStoreEmpresaId,
        // resolvido no JwtStrategy a partir do header x-store-id). Mesmo
        // fallback já usado no resto deste controller/service (ver
        // ensureManagedStoreAccess em stores.service.ts).
        const empresaId = req.user?.isAdminMaster
            ? req.user?.activeStoreEmpresaId
            : req.user?.empresaId;

        return this.storesService.create(body, empresaId ?? null);
    }

    @Get()
    async findAll(@Req() req: any) {
        return this.storesService.findAll(req.user);
    }

    // Lista pro seletor de loja do topo e pra tela "escolha a loja" do
    // login — precisa vir ANTES de ':id' na ordem das rotas, senão o Nest
    // tentaria casar "switcher" como se fosse um :id. Ver comentário em
    // storesService.findAllForSwitcher sobre por que essa lista é
    // diferente da de Cadastros → Lojas (findAll).
    @Get('switcher')
    async findAllForSwitcher(@Req() req: any) {
        return this.storesService.findAllForSwitcher(req.user);
    }

    @Get(':id')
    async findOne(@Param('id') id: string, @Req() req: any) {
        return this.storesService.findOne(id, req.user);
    }

    @Put(':id')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO)
    async update(
        @Param('id') id: string,
        @Body() body: UpdateStoreDto,
        @Req() req: any,
    ) {
        return this.storesService.update(id, body, req.user);
    }

    @Delete(':id')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO)
    async remove(@Param('id') id: string) {
        return this.storesService.remove(id);
    }

    // Exclusão de verdade — restrita ao dono do sistema (isAdminMaster).
    @Delete(':id/definitivo')
    @UseGuards(AdminMasterGuard)
    async removeDefinitivo(@Param('id') id: string) {
        return this.storesService.removeDefinitivo(id);
    }

    @Post(':id/users')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO)
    async linkUser(
        @Param('id') storeId: string,
        @Body() body: LinkUserStoreDto,
    ) {
        return this.storesService.linkUser(storeId, body.userId);
    }

    @Delete(':id/users/:userId')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO)
    async unlinkUser(
        @Param('id') storeId: string,
        @Param('userId') userId: string,
    ) {
        return this.storesService.unlinkUser(storeId, userId);
    }

    // Certificado digital (e-CNPJ) usado futuramente pra autenticar nas
    // APIs da Sefaz/NFS-e Nacional. Só metadado (nome do arquivo, data) é
    // devolvido — a senha e o caminho do arquivo nunca saem do backend.
    @Get(':id/certificate')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async getCertificateStatus(@Param('id') id: string, @Req() req: any) {
        return this.storesService.getCertificateStatus(id, req.user);
    }

    @Post(':id/certificate')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    @UseInterceptors(
        FileInterceptor('file', {
            storage: memoryStorage(),
            fileFilter: (_req, file, callback) => {
                const isValid = /\.(pfx|p12)$/i.test(
                    file.originalname || '',
                );

                if (!isValid) {
                    return callback(
                        new Error(
                            'Arquivo inválido. Envie um certificado .pfx ou .p12.',
                        ),
                        false,
                    );
                }

                callback(null, true);
            },
        }),
    )
    async uploadCertificate(
        @Param('id') id: string,
        @UploadedFile() file: Express.Multer.File,
        @Body('password') password: string,
        @Req() req: any,
    ) {
        return this.storesService.saveCertificate(
            id,
            file,
            password,
            req.user,
        );
    }

    @Delete(':id/certificate')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async removeCertificate(@Param('id') id: string, @Req() req: any) {
        return this.storesService.removeCertificate(id, req.user);
    }

    // Só testa se o certificado autentica na Sefaz (ambiente de
    // homologação) — não busca nem grava nenhuma NF ainda.
    @Post(':id/certificate/test-connection')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async testCertificateConnection(@Param('id') id: string, @Req() req: any) {
        return this.storesService.testCertificateConnection(id, req.user);
    }

    // Volta a busca de NFS-e dessa loja pro NSU 0 (recupera notas puladas).
    @Post(':id/certificate/rebuscar-nfse')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async rebuscarNfseDoInicio(@Param('id') id: string, @Req() req: any) {
        return this.storesService.rebuscarNfseDoInicio(id, req.user);
    }

    // Temporário: ajuda a descobrir o endereço certo da API da Sefaz.
    @Post(':id/certificate/diagnostics')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async runCertificateDiagnostics(@Param('id') id: string, @Req() req: any) {
        return this.storesService.runCertificateDiagnostics(id, req.user);
    }

    // Testa se o certificado autentica no webservice de NF-e de mercadoria
    // (produção nacional) — serviço diferente do de NFS-e acima.
    @Post(':id/certificate/test-goods-connection')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async testGoodsConnection(@Param('id') id: string, @Req() req: any) {
        return this.storesService.testGoodsConnection(id, req.user);
    }

    // Histórico das últimas tentativas de busca na Sefaz/ADN (manuais e
    // automáticas), pra dar visibilidade a erros que aconteceram sem
    // ninguém olhando — ex: a busca automática de madrugada.
    @Get(':id/sefaz-sync-logs')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async getSefazSyncLogs(@Param('id') id: string, @Req() req: any) {
        return this.storesService.getSefazSyncLogs(id, req.user);
    }

    // Painel de módulos contratados por loja — restrito a isAdminMaster
    // (só você). Não usa @Roles/RolesGuard de propósito: é uma camada
    // acima do perfil dentro da loja, nem Proprietário chega aqui.
    @Get('admin/modules-catalog')
    @UseGuards(AdminMasterGuard)
    getModulesCatalog() {
        return ALL_STORE_MODULES.map((module) => ({
            value: module,
            label: MODULE_LABELS[module],
        }));
    }

    @Patch(':id/modules')
    @UseGuards(AdminMasterGuard)
    async updateModules(
        @Param('id') id: string,
        @Body() body: UpdateStoreModulesDto,
    ) {
        return this.storesService.updateModules(id, body.enabledModules as StoreModule[]);
    }

    // Credencial da API Meep (vendas do bar/restaurante). Só metadado
    // (StoreId Meep, login, ativo/inativo) é devolvido — subscription key
    // e senha nunca saem do backend. Hoje só a loja Contagem tem valor
    // aqui, mas o cadastro já existe (vazio) pra Anchieta e Raiz.
    @Get(':id/meep-credential')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async getMeepCredentialStatus(@Param('id') id: string, @Req() req: any) {
        return this.storesService.getMeepCredentialStatus(id, req.user);
    }

    @Post(':id/meep-credential')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async saveMeepCredential(
        @Param('id') id: string,
        @Body() body: SaveMeepCredentialDto,
        @Req() req: any,
    ) {
        return this.storesService.saveMeepCredential(id, body, req.user);
    }

    @Delete(':id/meep-credential')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async removeMeepCredential(@Param('id') id: string, @Req() req: any) {
        return this.storesService.removeMeepCredential(id, req.user);
    }

    @Patch(':id/meep-credential/active')
    @Roles(UserRole.ADMINISTRATIVO, UserRole.PROPRIETARIO, UserRole.GERENTE)
    async setMeepCredentialActive(
        @Param('id') id: string,
        @Body('active') active: boolean,
        @Req() req: any,
    ) {
        return this.storesService.setMeepCredentialActive(id, !!active, req.user);
    }
}