import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const entryParams = new URLSearchParams(window.location.hash.slice(1));
const entryType = entryParams.get('type');
export const recoveryLinkError = entryParams.has('error') || entryParams.has('error_code');
export const firstAccess = entryType === 'invite' || entryType === 'recovery';
const client = createClient('https://dybmkmohknbryzmnglwf.supabase.co','sb_publishable_2OQzoDMfcqUhqrt9OFiKTQ_dKFxptZw');
const result = async operation => {
  const {data,error} = await operation;
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha inválidos.' : error.message);
  return data;
};
const profile = user => client.from('colaboradoras').select('*').eq('usuario',user.id).maybeSingle();
const activeVideos = (query, accountId, first, end) =>
  query.eq('colaboradora',accountId).gte('dia',first).lt('dia',end).is('removido_em',null);

function compareVideoDays(days, files) {
  const byDay = new Map(days.map(row => [row.dia, {
    dia:row.dia, lancados:row.videos ?? 0, ativos:0, removidos:0
  }]));
  let jowflix = 0;
  for (const file of files) {
    if (!byDay.has(file.dia)) {
      byDay.set(file.dia,{dia:file.dia,lancados:0,ativos:0,removidos:0});
    }
    const day = byDay.get(file.dia);
    if (file.removido_em) day.removidos++;
    else {
      day.ativos++;
      jowflix++;
    }
  }
  const divergencias = [...byDay.values()].filter(day => day.lancados !== day.ativos)
    .sort((left,right) => left.dia.localeCompare(right.dia));
  return {jowflix,divergencias};
}

async function listVideoRecords(accountId, first, end) {
  const files = [];
  const pageSize = 100;
  for (let start = 0; ; start += pageSize) {
    const page = await result(client.from('video_arquivos').select('dia,removido_em')
      .eq('colaboradora',accountId).gte('dia',first).lt('dia',end)
      .order('dia').order('id').range(start,start + pageSize - 1));
    files.push(...page);
    if (page.length < pageSize) return files;
  }
}

async function flixReviews(month) {
  const reviews = await result(client.rpc('jow_flix_reviews_for_month',{p_month:month + '-01'}));
  const byVideo = new Map();
  for (const {videos,...reviewer} of reviews) {
    for (const id of videos) {
      if (!byVideo.has(id)) byVideo.set(id,[]);
      byVideo.get(id).push(reviewer);
    }
  }
  return byVideo;
}

const serializeClose = row => ({...row, colaboradora:row.colaboradoras?.nome, mes:row.mes.slice(0,7)});

async function listAgenda(accountId, first, last) {
  const tasks = [];
  const pageSize = 100;
  for (let start = 0; ; start += pageSize) {
    let query = client.from('agenda_demandas').select('id,dia,titulo,horario,observacao,concluida,justificativa_nao_executada').eq('colaboradora',accountId);
    if (first) query = query.gte('dia',first).lte('dia',last);
    const page = await result(query.order('dia').order('horario',{nullsFirst:false}).order('id')
      .range(start,start + pageSize - 1));
    tasks.push(...page);
    if (page.length < pageSize) return tasks;
  }
}

export async function api(path, body) {
  const [route, query] = path.split('?');
  if (route === 'login') {
    await result(client.auth.signInWithPassword({email:body.login.trim(),password:body.senha}));
    return {};
  }
  if (route === 'recover-password') {
    const redirectTo = window.location.origin + window.location.pathname.replace(/index\.html$/, '');
    const {error} = await client.auth.resetPasswordForEmail(body.login.trim(), {redirectTo});
    if (error) {
      throw new Error(error.status === 429
        ? 'Aguarde um pouco antes de pedir outro link.'
        : 'Não foi possível solicitar o link agora. Tente novamente em instantes.');
    }
    return {};
  }
  if (route === 'logout') {
    await result(client.auth.signOut({scope:'local'}));
    return {};
  }
  const {session} = await result(client.auth.getSession());
  if (!session && route === 'me') return {me:null,setup:false};
  if (!session) throw new Error('Entre para continuar.');
  if (route === 'video-thumbnail') return result(client.rpc('registrar_miniatura_video',{
    p_id:body.id,p_miniatura:body.image
  }));
  if (route === 'remove-video') return result(client.rpc('ocultar_video',{p_id:body.id}));
  if (route === 'drive-chunk') {
    const response = await fetch('https://dybmkmohknbryzmnglwf.supabase.co/functions/v1/drive-videos', {
      method:'POST',headers:{Authorization:'Bearer '+session.access_token,'x-drive-session':body.ticket,'x-drive-range':body.range},
      body:body.chunk
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Não foi possível enviar este trecho.');
    return data;
  }
  if (route === 'drive') {
    const response = await fetch('https://dybmkmohknbryzmnglwf.supabase.co/functions/v1/drive-videos', {
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Não foi possível acessar o Drive.');
    return data;
  }
  if (route === 'access') return { signedIn: true };
  if (route === 'password') {
    if (typeof body.senha !== 'string' || body.senha.length < 12) throw new Error('Use uma senha com pelo menos 12 caracteres.');
    await result(client.auth.updateUser({password:body.senha}));
    return {};
  }
  const user = session.user;
  const admin = user.app_metadata?.jow_role === 'admin';
  if (route === 'me') {
    const account = admin ? null : await result(profile(user));
    if (!admin && !account) throw new Error('Seu usuário ainda não está vinculado a uma colaboradora.');
    return {setup:false,me:{admin,nome:account?.nome || user.user_metadata?.nome || 'Administrador'}};
  }
  if (route === 'profile-photo') {
    return result(client.rpc(admin ? 'jow_flix_admin_photo' : 'jow_profile_photo',{p_photo:body?.photo ?? null,p_save: Boolean(body)}));
  }
  if (route === 'flix-review') {
    if (!admin) throw new Error('Acesso administrativo necessário.');
    return result(client.rpc('jow_flix_review',{p_video:body.id,p_seen:body.seen}));
  }
  if (route === 'team-flix') {
    if (!admin) throw new Error('Acesso administrativo necessário.');
    const month = new URLSearchParams(query).get('mes');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Selecione um mês válido.');
    const first = month + '-01';
    const next = new Date(first + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth()+1);
    const files = [];
    const pageSize = 100;
    const end = next.toISOString().slice(0,10);
    for (let start = 0; ; start += pageSize) {
      const page = await result(client.from('video_arquivos')
        .select('id,dia,nome,tamanho,drive_url,criado_em,colaboradoras(nome)')
        .gte('dia',first).lt('dia',end).is('removido_em',null)
        .order('criado_em',{ascending:false}).order('id').range(start,start + pageSize - 1));
      files.push(...page);
      if (page.length < pageSize) break;
    }
    const reviews = await flixReviews(month);
    return files.map(file => ({...file,author:file.colaboradoras,reviews:reviews.get(file.id) ?? []}));
  }
  if (route === 'ranking') {
    const month = new URLSearchParams(query).get('mes');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Selecione um mês válido.');
    return result(client.rpc('jow_efficiency_ranking',{p_month:month + '-01'}));
  }
  const closures = () => client.from('fechamentos').select('*,colaboradoras(nome)').order('mes',{ascending:false});
  if (route === 'team') {
    const [people,units,history] = await Promise.all([
      result(client.from('colaboradoras').select('id,nome,unidade').order('nome')),
      result(client.from('unidades').select('*').order('nome')),
      result(closures())
    ]);
    return {accounts:people.map(person=>({...person,login:person.id})),units,history:history.map(serializeClose)};
  }
  if (route === 'team-efficiency') {
    if (!admin) throw new Error('Acesso administrativo necessário.');
    const month = new URLSearchParams(query).get('mes');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Selecione um mês válido.');
    const first = month + '-01';
    const next = new Date(first + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1);
    const end = next.toISOString().slice(0,10);
    const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
    next.setUTCDate(0);
    const last = today < end ? today : next.toISOString().slice(0,10);
    const [people, units, closures] = await Promise.all([
      result(client.from('colaboradoras').select('id,nome,unidade').order('nome')),
      result(client.from('unidades').select('id,nome,meta_inicial')),
      result(client.from('fechamentos').select('colaboradora,contatos,videos').eq('mes',first))
    ]);
    const byUnit = new Map(units.map(unit => [unit.id,unit]));
    const byClosure = new Map(closures.map(row => [row.colaboradora,row]));
    return Promise.all(people.map(async person => {
      const closed = byClosure.get(person.id);
      const [days, tasks, files] = await Promise.all([
        result(client.from('diarios').select('dia,contatos,videos')
          .eq('colaboradora',person.id).gte('dia',first).lt('dia',end)),
        last < first ? [] : listAgenda(person.id,first,last).catch(() => null),
        listVideoRecords(person.id,first,end)
      ]);
      const unit = byUnit.get(person.unidade);
      return {
        id:person.id, nome:person.nome, unidade:unit?.nome, meta:unit?.meta_inicial,
        contatos:closed?.contatos ?? (days.length ? days.reduce((sum, row) => sum + row.contatos,0) : null),
        videos:closed?.videos ?? (days.length ? days.reduce((sum, row) => sum + row.videos,0) : null),
        ...compareVideoDays(days,files), fechamentoAprovado:Boolean(closed),
        demandas:tasks?.length, concluidas:tasks?.filter(task => task.concluida).length
      };
    }));
  }
  if (route === 'agenda-create') {
    const account = await result(admin
      ? client.from('colaboradoras').select('id').eq('id',body.login).single()
      : profile(user));
    if (!account) throw new Error('Acesso ainda não vinculado.');
    return result(client.from('agenda_demandas').insert({
      colaboradora:account.id,dia:body.dia,titulo:body.titulo.trim(),
      horario:body.horario || null,observacao:body.observacao.trim()
    }));
  }
  if (route === 'agenda-delete') {
    await result(client.from('agenda_demandas').delete().eq('id',body.id).select('id').single());
    return {};
  }
  if (route === 'agenda-status') {
    const reason = body.justificativa?.trim() ?? null;
    if (reason !== null && (!reason || reason.length > 1000 || body.concluida)) {
      throw new Error('Informe uma justificativa válida de até 1.000 caracteres.');
    }
    return result(client.from('agenda_demandas').update({
      concluida:body.concluida,justificativa_nao_executada:reason
    })
      .eq('id',body.id).select('id').single());
  }
  if (route === 'dashboard') {
    const params = new URLSearchParams(query);
    const month = params.get('mes');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Selecione um mês válido.');
    const account = await result(admin
      ? client.from('colaboradoras').select('*').eq('id',params.get('login')).single()
      : profile(user));
    if (!account) throw new Error('Acesso ainda não vinculado.');
    const first = month + '-01';
    const next = new Date(first + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth()+1);
    const [unit,days,history,entries,agenda,files,authorPhoto,reviews] = await Promise.all([
      result(client.from('unidades').select('*').eq('id',account.unidade).single()),
      result(client.from('diarios').select('dia,contatos,videos,comentarios').eq('colaboradora',account.id).gte('dia',first).lt('dia',next.toISOString().slice(0,10)).order('dia')),
      result(closures().eq('colaboradora',account.id)),
      result(client.from('feedback').select('texto').eq('colaboradora',account.id).eq('mes',first).order('id',{ascending:false})),
      listAgenda(account.id).catch(() => null),
      result(activeVideos(client.from('video_arquivos').select('id,dia,nome,tamanho,drive_url,miniatura_jpeg,criado_em'),
        account.id,first,next.toISOString().slice(0,10)).order('criado_em',{ascending:false})),
      result(client.rpc('jow_flix_author_photo',{p_author:account.id})).catch(() => null),
      flixReviews(month).catch(() => null)
    ]);
    const rows = history.map(serializeClose);
    const closed = rows.find(row=>row.mes===month);
    const total = days.reduce((sum,row)=>sum+row.contatos,0);
    const bonus = closed?.bonus_contatos ?? (total>=unit.meta_maxima ? 75000 : total===unit.meta_inicial ? 50000 : total>unit.meta_inicial || !days.length ? null : 0);
    return {unit,days,history:rows,closed,bonus,feedback:entries,files:files.map(file=>({...file,reviews:reviews?.get(file.id) ?? [],reviewsUnavailable:!reviews})),agenda,author:{nome:account.nome,photo:authorPhoto}};
  }
  if (route === 'day') {
    const account = await result(profile(user));
    if (!account) throw new Error('Acesso ainda não vinculado.');
    // Update only editable columns. Insert the date and owner only for a new row.
    const table = () => client.from('diarios');
    const values = {contatos:body.contatos,videos:body.videos};
    const update = () => table().update(values).eq('colaboradora',account.id).eq('dia',body.dia).select('dia');
    if ((await result(update())).length) return {};
    const {error} = await table().insert({...values,comentarios:'sem_avaliacao',colaboradora:account.id,dia:body.dia});
    if (error?.code === '23505' && (await result(update())).length) return {};
    if (error) throw new Error(error.message);
    return {};
  }
  if (route === 'feedback') return result(client.from('feedback').insert({colaboradora:body.login,mes:body.mes+'-01',texto:body.texto}));
  if (route === 'close') return result(client.rpc('aprovar_fechamento',{
    p_colaboradora:body.login,p_mes:body.mes+'-01',p_em_dia:body.emDia,
    p_bonus_contatos:body.bonusContatos,p_bonus_videos:body.bonusVideos,p_ajuda:body.ajuda,p_nota:body.nota
  }));
  throw new Error('Ação indisponível.');
}
