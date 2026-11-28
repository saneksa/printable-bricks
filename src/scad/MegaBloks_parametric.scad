// Параметрический блок по MegaBloks1x1_v1.f3d и STL в этой папке.
// Все размеры в миллиметрах. F6 -> Файл -> Экспорт -> STL.

/* [Форма] */
// Размер прямоугольного блока в ячейках; X — вдоль длинной стороны.
cells_x = 2; // [1:20]
cells_y = 1; // [1:20]
// false: прямоугольник; true: использовать cell_map ниже.
use_cell_map = false;

/* [Размеры] */
pitch = 31.5;
body_height = 37.5;
wall = 1.0;
roof = 1.0;
corner_radius = 1.0;

/* [Шип] */
stud_diameter = 27.16;
stud_height = 19.7;
stud_taper_height = 5.0;
stud_taper_radial = 5.0;
stud_wall = 1.0;
stud_cap = 1.0;
// Уменьшение диаметра шипа относительно исходной модели, мм.
stud_diameter_reduction = 0.0;

/* [Посадка и внутренние рёбра] */
rib_width = 2.0;
rib_depth = 4.0;
rib_offset = 8.75;
rib_leadin_height = 4.0;
// Уменьшение глубины каждого ребра, мм. Больше = менее тугая посадка.
rib_relief = 0.0;

/* [Качество] */
facets = 96; // [32:16:192]

/* [Пользовательская маска] */
// Строки — Y от переднего края к заднему, элементы — X слева направо.
// 0 = нет ячейки; 1 = ячейка с шипом; 2 = ячейка без шипа.
// Пример L-образного блока; включите use_cell_map выше.
cell_map = [
    [1, 0],
    [1, 0],
    [1, 1]
];

/* [Hidden] */
$fn = facets;
eps = 0.02; // небольшие пересечения для надёжного объединения тел
effective_rib_depth = rib_depth - rib_relief;
stud_r = (stud_diameter - stud_diameter_reduction) / 2;
inner_r = stud_r - stud_wall;
straight_h = stud_height - stud_taper_height;
// Пересечение параллельной внутренней поверхности конуса с цилиндром.
slope = stud_taper_radial / stud_taper_height;
inner_cone_start = straight_h - stud_wall * (sqrt(1 + slope*slope) - 1) / slope;
inner_cone_top = stud_height - stud_cap;
inner_top_r = inner_r - slope * (inner_cone_top - inner_cone_start);

assert(cells_x >= 1 && cells_y >= 1 && cells_x == floor(cells_x) && cells_y == floor(cells_y), "Размеры блока должны быть целыми и не меньше 1");
assert(pitch > 0 && wall > 0 && 2*wall < pitch && roof > 0 && roof < body_height, "Проверьте размер ячейки, стенку, крышу и высоту");
assert(corner_radius > 0 && corner_radius <= pitch/2, "Недопустимый радиус угла");
assert(stud_wall > 0 && stud_cap > 0 && stud_height > stud_cap && stud_taper_height > 0 && stud_taper_radial > 0 && straight_h > 0, "Проверьте размеры шипа");
assert(stud_r > stud_taper_radial && stud_r < pitch/2 && inner_r > 0 && inner_cone_start > 0 && inner_cone_top > inner_cone_start && inner_top_r > 0, "Невозможная геометрия полого шипа");
assert(rib_width > 0 && effective_rib_depth > 0 && rib_offset >= 0 && rib_offset + rib_width/2 < pitch/2-wall && effective_rib_depth < pitch/2-wall-rib_offset-rib_width/2, "Проверьте расположение, ширину или глубину рёбер");
assert(rib_leadin_height > 0 && rib_leadin_height < body_height-roof, "Недопустимая высота захода рёбер");
assert(!use_cell_map || (len(cell_map) > 0 && len(cell_map[0]) > 0 && min([for (row = cell_map) len(row) == len(cell_map[0]) ? 1 : 0]) == 1), "Маска должна быть непустой и прямоугольной");
assert(!use_cell_map || min([for (row = cell_map, v = row) (v == 0 || v == 1 || v == 2) ? 1 : 0]) == 1, "В маске допустимы только 0, 1 и 2");
assert(!use_cell_map || max([for (row = cell_map, v = row) v]) > 0, "Маска не содержит ячеек");

// Список активных ячеек: [столбец X, строка Y, тип].
function active_cells() =
    use_cell_map
        ? [for (y = [0:len(cell_map)-1], x = [0:len(cell_map[y])-1])
               if (cell_map[y][x] != 0) [x, y, cell_map[y][x]]]
        : [for (y = [0:cells_y-1], x = [0:cells_x-1]) [x, y, 1]];
cells = active_cells();

// Квадратная призма ячейки. Скругление делается не здесь, а по внешнему
// контуру всего блока: иначе на стыках четырёх ячеек остаются сквозные щели.
module cell_prism() {
    linear_extrude(height=body_height)
        square([pitch, pitch], center=true);
}

// Внешний контур блока: объединение квадратов ячеек со скруглением
// только наружных углов. Внутренние стыки остаются плоскими и герметичными.
module block_footprint_2d() {
    offset(r=corner_radius)
        offset(r=-corner_radius)
            for (c = cells)
                translate([c[0]*pitch, c[1]*pitch])
                    square([pitch, pitch], center=true);
}

// Ребро идёт от внутренней стенки внутрь; внизу имеет плавный заход 4 мм.
// Геометрия приведена для правой стенки; затем поворачивается на 90 градусов.
module rib_on_right(y) {
    inner_edge = pitch/2 - wall;
    z_top = body_height - roof + eps;
    hull() {
        translate([inner_edge-eps, y-rib_width/2, 0])
            cube([2*eps, rib_width, eps]);
        translate([inner_edge-effective_rib_depth, y-rib_width/2, rib_leadin_height])
            cube([effective_rib_depth+eps, rib_width, eps]);
    }
    translate([inner_edge-effective_rib_depth, y-rib_width/2, rib_leadin_height])
        cube([effective_rib_depth+eps, rib_width, z_top-rib_leadin_height]);
}

module cell_shell() {
    union() {
        difference() {
            cell_prism();
            translate([-(pitch/2-wall), -(pitch/2-wall), -eps])
                cube([pitch-2*wall, pitch-2*wall, body_height-roof+eps]);
        }
        for (angle = [0:90:270], side = [-1,1])
            rotate([0,0,angle]) rib_on_right(side*rib_offset);
    }
}

module hollow_stud() {
    difference() {
        union() {
            translate([0,0,body_height-eps]) cylinder(r=stud_r, h=straight_h+eps);
            translate([0,0,body_height+straight_h-eps])
                cylinder(r1=stud_r, r2=stud_r-stud_taper_radial, h=stud_taper_height+eps);
        }
        // Отверстие сообщается с нижней полостью; над ним остаётся крышка.
        translate([0,0,body_height-roof-eps])
            cylinder(r=inner_r, h=roof+inner_cone_start+eps);
        translate([0,0,body_height+inner_cone_start-eps])
            cylinder(r1=inner_r, r2=inner_top_r, h=inner_cone_top-inner_cone_start+eps);
    }
}

// Отдельные ячейки соприкасаются по плоской части боковых стенок,
// как в исходных STL. Внутренние двойные стенки намеренно сохранены.
module cell(has_stud=true) {
    if (has_stud) {
        // Полость шипа вычитается также из крыши корпуса.
        difference() {
            union() { cell_shell(); hollow_stud(); }
            translate([0,0,body_height-roof-eps])
                cylinder(r=inner_r, h=roof+inner_cone_start+eps);
        }
    } else cell_shell();
}

intersection() {
    union() {
        for (c = cells)
            translate([c[0]*pitch, c[1]*pitch, 0]) cell(c[2] == 1);
    }
    // Срезает только наружные углы, не трогая внутренние стыки.
    linear_extrude(height=body_height+stud_height+1)
        block_footprint_2d();
}
