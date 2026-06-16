import { NextResponse } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';

export async function GET() {
  try {
    // 获取数据目录路径
    const dataDir = join(process.cwd(), 'public', 'data');
    
    // 加载国家贸易汇总数据
    const summaryPath = join(dataDir, 'country-trade-summary.json');
    const summaryContent = readFileSync(summaryPath, 'utf-8');
    const summaryData = JSON.parse(summaryContent);
    
    // 统计国家数量
    const countryCount = summaryData.countryCount || Object.keys(summaryData.countries || {}).length;
    
    // 统计年份跨度（从数据中提取唯一年份）
    const years = new Set<number>();
    Object.values(summaryData.countries || {}).forEach((country: any) => {
      if (country.yearly) {
        Object.keys(country.yearly).forEach(year => years.add(parseInt(year)));
      }
    });
    const yearCount = years.size;
    
    // 统计双边贸易路线（加载双边贸易数据）
    const bilateralPath = join(dataDir, 'table6_bilateral_export_year.json');
    const bilateralContent = readFileSync(bilateralPath, 'utf-8');
    const bilateralData = JSON.parse(bilateralContent);
    const tradeRoutes = new Set<string>();
    
    if (Array.isArray(bilateralData)) {
      bilateralData.forEach((item: any) => {
        const route = `${item.exporter_location_code}-${item.importer_location_code}`;
        tradeRoutes.add(route);
      });
    } else if (typeof bilateralData === 'object') {
      // 处理对象形式的数据
      Object.values(bilateralData).forEach((yearData: any) => {
        if (Array.isArray(yearData)) {
          yearData.forEach((item: any) => {
            const route = `${item.exporter_location_code}-${item.importer_location_code}`;
            tradeRoutes.add(route);
          });
        }
      });
    }
    
    const routeCount = tradeRoutes.size;
    
    // 从双边贸易数据中动态统计所有产品/行业类别
    const products = new Set<string>();
    if (Array.isArray(bilateralData)) {
      bilateralData.forEach((item: any) => {
        const product = item['product_id / sector'];
        if (product) products.add(product);
      });
    } else if (typeof bilateralData === 'object') {
      Object.values(bilateralData).forEach((yearData: any) => {
        if (Array.isArray(yearData)) {
          yearData.forEach((item: any) => {
            const product = item['product_id / sector'];
            if (product) products.add(product);
          });
        }
      });
    }
    const productCount = products.size;
    
    return NextResponse.json({
      countryCount,
      yearCount,
      routeCount,
      productCount,
      source: 'al_result_v18.8.xlsx → table6_bilateral_export_year',
      dataPeriod: years.size > 0 ? `${Math.min(...years)}-${Math.max(...years)}` : 'N/A'
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    return NextResponse.json(
      { error: 'Failed to fetch statistics' },
      { status: 500 }
    );
  }
}