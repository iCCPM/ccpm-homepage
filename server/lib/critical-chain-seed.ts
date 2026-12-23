export const CRITICAL_CHAIN_SEED = {
  tabs: [
    { id: 'theory', label: '理论科普' },
    { id: 'method', label: '应用方法' },
    { id: 'effect', label: '应用效果' },
    { id: 'cases', label: '应用案例' },
  ],
  theory: {
    diagramNote: '关键路径关注最长技术路径；关键链在资源约束下识别缓冲与消耗。',
    terms: [
      { term: '关键链', def: '考虑资源争用后的项目制约链条（示例定义）' },
      { term: '接驳缓冲', def: '喂入关键链的路径缓冲（示例）' },
      { term: '项目缓冲', def: '置于链条末端吸收波动（示例）' },
    ],
  },
  method: {
    steps: [
      '识别资源约束下的关键链',
      '设置接驳/项目缓冲并监控消耗',
      '按缓冲燃尽触发纠偏',
    ],
  },
  effect: {
    expected: ['缩短安全时间叠加', '提前暴露资源冲突'],
    pilot: ['示意试点：缓冲可视看板'],
    verified: [] as string[],
    note: '预期 / 试点 / 已验证必须分列；本环境无已验证生产成效',
  },
  cases: [
    {
      title: '示意案例：多项目资源缓冲监控',
      scope: '示例范围',
      background: '示例背景，非真实项目',
      source: '本地示例文稿',
    },
  ],
  exampleBanner: '示例数据，非生产数据',
}
