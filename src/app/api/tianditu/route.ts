import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MAX_ZOOM = 18;
const MAX_TILE_BYTES = 8 * 1024 * 1024;
const TIANDITU_LAYERS = new Set(['img', 'cia']);

function parseInteger(value: string | null) {
  if (value === null || !/^\d+$/.test(value)) return null;

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const z = parseInteger(params.get('z'));
  const x = parseInteger(params.get('x'));
  const y = parseInteger(params.get('y'));
  const layer = params.get('layer') ?? '';
  const matrixSet = params.get('matrixSet');
  const tk = (params.get('tk') ?? '').trim();

  if (!/^[A-Za-z0-9_-]{1,128}$/.test(tk)) {
    return NextResponse.json({ error: '请先填写有效的天地图 Key' }, { status: 400 });
  }

  if (
    z === null ||
    z < 1 ||
    z > MAX_ZOOM ||
    x === null ||
    x >= 2 ** z ||
    y === null ||
    y >= 2 ** (z - 1) ||
    !TIANDITU_LAYERS.has(layer) ||
    matrixSet !== 'c'
  ) {
    return NextResponse.json({ error: '无效的天地图瓦片参数' }, { status: 400 });
  }

  const subdomain = (x + y) % 8;
  const upstreamUrl = new URL(
    `https://t${subdomain}.tianditu.gov.cn/${layer}_c/wmts`
  );
  upstreamUrl.search = new URLSearchParams({
    SERVICE: 'WMTS',
    REQUEST: 'GetTile',
    VERSION: '1.0.0',
    LAYER: layer,
    STYLE: 'default',
    TILEMATRIXSET: 'c',
    FORMAT: 'tiles',
    TILEMATRIX: String(z),
    TILEROW: String(y),
    TILECOL: String(x),
    tk,
  }).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const upstream = await fetch(upstreamUrl, {
      cache: 'no-store',
      headers: { Accept: 'image/*' },
      redirect: 'error',
      signal: controller.signal,
    });

    const contentType = upstream.headers.get('content-type') ?? '';
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => undefined);
      return NextResponse.json(
        { error: '天地图瓦片请求失败' },
        { status: upstream.status }
      );
    }

    if (!contentType.toLowerCase().startsWith('image/')) {
      await upstream.body?.cancel().catch(() => undefined);
      return NextResponse.json(
        { error: '天地图返回了非图片响应，请检查 Key 和图层权限' },
        { status: 502 }
      );
    }

    const tile = await upstream.arrayBuffer();
    if (tile.byteLength === 0 || tile.byteLength > MAX_TILE_BYTES) {
      return NextResponse.json(
        { error: '天地图瓦片大小无效' },
        { status: 502 }
      );
    }

    return new NextResponse(tile, {
      headers: {
        'Cache-Control': 'private, max-age=86400',
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json(
      { error: '无法连接天地图瓦片服务' },
      { status: 502 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
