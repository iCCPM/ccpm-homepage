import type { DataProvenance } from '../../shared/types.js'
import { config } from './config.js'

export interface CatalogMeta {
  batch: string | null
  dataAsOf: string | null
  source: string | null
  isExample: boolean
  updatedAt: string
  updatedBy: string | null
}

export function exampleProv(
  sourceLabel: string,
  口径: string,
  unit: string,
  extra?: Partial<DataProvenance>,
): DataProvenance {
  return {
    sourceLabel,
    口径,
    unit,
    updatedAt: config.dataAsOf,
    snapshotBatch: config.snapshotBatch,
    isExample: true,
    ...extra,
  }
}

/**
 * 根据已发布目录批次元数据生成 provenance。
 * source/dataAsOf/batch 缺省时回退到配置与调用方给出的来源名；是否示例以批次为准。
 */
export function catalogProv(
  meta: CatalogMeta,
  sourceLabel: string,
  口径: string,
  unit: string,
  extra?: Partial<DataProvenance>,
): DataProvenance {
  return {
    sourceLabel: meta.source || sourceLabel,
    口径,
    unit,
    updatedAt: meta.dataAsOf || config.dataAsOf,
    snapshotBatch: meta.batch || config.snapshotBatch,
    isExample: meta.isExample,
    ...extra,
  }
}
