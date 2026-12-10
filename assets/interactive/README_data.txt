海洋金属元素交互点状图数据包
生成日期：2026-12-10
============================================================

1. meta.json
   - elements：38 个元素（中文名、符号、主形态、等级）
   - forms：54 个形态的标签、单位、等级、三分位分级界线、观测数

2. depth/<form>.json
   每个形态一个文件，数组格式：
     [经度(°), 纬度(°), 浓度, 深度(m)]
   仅保留浓度 > 0 的有效观测；浓度单位见 meta.json 的 unit 字段。

3. 分级
   按每个形态全部有效观测值的三分位数（33.3%、66.7%）分级；
   低于/等于第一分界为黄色，高于第一且低于/等于第二为橙色，其余红色。
   图例数字按可读性取整；数值很小的形态保留小数，236U 使用科学计数法。

4. 数据等级
   A  多航次互校、标准物质控制，误差 < 10%，可定量估算
   B  单航次或来源基本一致，误差 10%–30%，建议按区间使用
   C  数据稀少、方法差异大，误差 > 50%，仅作量级参考

5. 数据来源
   - GEOTRACES Intermediate Data Product 2025 (IDP2025)
     https://www.geotraces.org/idp2025/
   - GEBCO 2024 Grid (15 arcsec)，https://www.gebco.net/
   - Natural Earth 1:50m land，https://www.naturalearthdata.com/
   - PB2002 plate boundaries, Bird (2003), doi:10.1029/2001GC000252
   - WOA18 (1°), https://www.ncei.noaa.gov/products/world-ocean-atlas
     （用于资源量估算的水团/盐度输入，本页未叠加）

6. 说明
   本数据包为可视化用途的整理版本；正式发表或数据交换请引用原始
   GEOTRACES 变量名与 IDP2025。
