// Параметрический блок по MegaBloks1x1_v1.f3d и STL в этой папке.
// Все размеры в миллиметрах. F6 -> Файл -> Экспорт -> STL.

/* [Форма] */
// Что строить: обычный блок, шасси, отдельное колесо или неподвижный адаптер BRIO.
part = "block"; // [block:Обычный блок,wheel_base:Колёсное шасси,wheel:Колесо,brio_adapter:Переходник BRIO]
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

/* [Колёсное шасси] */
chassis_thickness = 7.9;
// Расстояние от торцов шасси до центров осей.
axle_end_inset = 4.0;
// Максимальное расстояние между соседними парами колёс вдоль X, мм.
// Эвристика: подбирайте с учётом веса, материала и жёсткости основания.
axle_max_spacing = 90.0;
axle_length = 14.0;
axle_diameter = 6.7;
axle_head_diameter = 8.2;
axle_head_length = 1.8;
axle_slot_width = 1.5;
axle_slot_depth = 5.5;

/* [Колесо] */
wheel_diameter = 22.3;
wheel_thickness = 12.56;
wheel_bore_diameter = 8.1;
wheel_recess_diameter = 18.2;
wheel_recess_depth = 2.03;

/* [Неподвижный переходник BRIO] */
adapter_height = 26.0; // Высота корпуса с гнёздами Mega Bloks, без рельса
adapter_roof = 3.0;
// Глубина внутренних рёбер снизу переходника, мм. Больше — туже держат блоки Mega Bloks.
adapter_rib_depth = 4.5;
brio_width = 40.0;
brio_length = 22.0; // Длина короткой рельсовой площадки без выступа
brio_height = 12.0;
brio_groove_spacing = 25.7;
brio_groove_top = 6.75;
brio_groove_bottom = 4.75;
brio_groove_depth = 2.9;
brio_male_radius = 6.0;
brio_male_neck = 6.0;
brio_male_offset = 12.0;
brio_female_radius = 6.5;
brio_female_neck = 7.3;
brio_female_offset = 11.5;
brio_clearance = 0.0; // На сторону: уменьшает выступ и увеличивает гнездо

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
assert(part == "block" || part == "wheel_base" || part == "wheel" || part == "brio_adapter", "Неизвестный тип детали");
assert(part != "wheel_base" || (!use_cell_map && cells_x >= 2), "Для шасси выберите прямоугольник: cells_x от 2, cells_y от 1, без маски");
assert(part != "wheel_base" || (chassis_thickness > axle_diameter && axle_end_inset > axle_diameter/2 && axle_end_inset < cells_x*pitch/2 && axle_max_spacing > 0 && axle_length > axle_head_length && axle_head_length > 0 && axle_diameter > 0 && axle_head_diameter > axle_diameter && axle_head_diameter < 2*chassis_thickness-axle_diameter && axle_slot_width > 0 && axle_slot_width < axle_diameter && axle_slot_depth > axle_head_length && axle_slot_depth < axle_length), "Проверьте размеры шасси, осей и прорези защёлки");
assert(part != "wheel_base" || axle_end_inset >= corner_radius, "Для крепления осей увеличьте axle_end_inset или уменьшите скругление углов");
assert(part != "wheel_base" || ((cells_x*pitch-2*axle_end_inset)/max(1,ceil((cells_x*pitch-2*axle_end_inset)/axle_max_spacing)) >= wheel_diameter+0.5), "Оси слишком близко: колёса пересекутся. Увеличьте axle_max_spacing или уменьшите диаметр колеса");
assert(part != "wheel" || (wheel_thickness > wheel_recess_depth && wheel_recess_depth > 0 && wheel_bore_diameter > 0 && wheel_recess_diameter > wheel_bore_diameter && wheel_recess_diameter < wheel_diameter), "Проверьте диаметр, толщину и углубление колеса");
assert((part != "wheel" && part != "wheel_base") || (axle_diameter < wheel_bore_diameter && wheel_bore_diameter < axle_head_diameter && axle_length > wheel_thickness), "Для вращения и защёлки: диаметр оси < отверстия < головки, длина оси > толщины колеса");
assert(part != "brio_adapter" || (!use_cell_map && cells_x >= 2 && cells_y >= 2), "Для переходника выберите прямоугольник не меньше 2×2 без маски");
assert(part != "brio_adapter" || (adapter_rib_depth > 0 && adapter_rib_depth < pitch/2-wall-rib_offset-rib_width/2), "Проверьте глубину рёбер переходника: они не должны выходить за отступ рёбер");
assert(part != "brio_adapter" || (adapter_roof > 0 && adapter_height-adapter_roof > rib_leadin_height && brio_height > brio_groove_depth && brio_groove_depth > 0 && brio_groove_bottom > 0 && brio_groove_top >= brio_groove_bottom && brio_groove_spacing > brio_groove_top && brio_groove_spacing+brio_groove_top < brio_width && brio_female_radius > 0 && brio_female_neck > 0 && brio_female_offset >= brio_female_radius && brio_length >= brio_female_offset+brio_female_radius && brio_clearance >= 0 && brio_male_radius > brio_clearance && brio_male_neck > 2*brio_clearance && brio_male_offset > brio_male_radius), "Проверьте размеры переходника, рельса и соединителей BRIO");
assert(part != "brio_adapter" || (cells_y*pitch >= brio_width && cells_x*pitch >= brio_length+2*(brio_male_offset+brio_male_radius)), "Рельс или выступ BRIO выходят за корпус: увеличьте размер переходника");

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
// depth — насколько ребро выступает от стенки; у переходника BRIO он свой (adapter_rib_depth).
module rib_on_right(y, h=body_height, roof_thickness=roof, depth=effective_rib_depth) {
    inner_edge = pitch/2 - wall;
    z_top = h - roof_thickness + eps;
    hull() {
        translate([inner_edge-eps, y-rib_width/2, 0])
            cube([2*eps, rib_width, eps]);
        translate([inner_edge-depth, y-rib_width/2, rib_leadin_height])
            cube([depth+eps, rib_width, eps]);
    }
    translate([inner_edge-depth, y-rib_width/2, rib_leadin_height])
        cube([depth+eps, rib_width, z_top-rib_leadin_height]);
}

module cell_shell(h=body_height, roof_thickness=roof, rib_depth_value=effective_rib_depth) {
    union() {
        difference() {
            linear_extrude(height=h) square([pitch,pitch], center=true);
            translate([-(pitch/2-wall), -(pitch/2-wall), -eps])
                cube([pitch-2*wall, pitch-2*wall, h-roof_thickness+eps]);
        }
        for (angle = [0:90:270], side = [-1,1])
            rotate([0,0,angle]) rib_on_right(side*rib_offset,h,roof_thickness,rib_depth_value);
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

module normal_block() {
    intersection() {
        union() {
            for (c = cells)
                translate([c[0]*pitch, c[1]*pitch, 0]) cell(c[2] == 1);
        }
        linear_extrude(height=body_height+stud_height+1) block_footprint_2d();
    }
}

// На шасси исходных STL выступы сплошные; их форма согласована с обычными шипами.
module solid_stud(z) {
    translate([0,0,z-eps]) cylinder(r=stud_r,h=straight_h+eps);
    translate([0,0,z+straight_h-eps])
        cylinder(r1=stud_r,r2=stud_r-stud_taper_radial,h=stud_taper_height+eps);
}

// Ось выступает к +Y; нижняя сторона срезана на уровне стола для печати.
module snap_axle() {
    intersection() {
        difference() {
            union() {
                translate([0,-eps,axle_diameter/2]) rotate([-90,0,0])
                    cylinder(d=axle_diameter,h=axle_length+eps);
                translate([0,axle_length-axle_head_length,axle_diameter/2]) rotate([-90,0,0])
                    cylinder(d1=axle_head_diameter,d2=axle_diameter,h=axle_head_length);
            }
            translate([-axle_slot_width/2,axle_length-axle_slot_depth,-eps])
                cube([axle_slot_width,axle_slot_depth+eps,chassis_thickness+2*eps]);
        }
        translate([-axle_head_diameter,-eps,0])
            cube([2*axle_head_diameter,axle_length+2*eps,chassis_thickness]);
    }
}
module wheeled_base() {
    // Крайние оси на axle_end_inset от торцов; остальные равномерно между ними.
    span = cells_x*pitch-2*axle_end_inset;
    intervals = max(1,ceil(span/axle_max_spacing));
    spacing = span/intervals;
    echo(str("Шасси: пар колёс = ",intervals+1,", колёс = ",2*(intervals+1),
             ", расстояние между осями = ",spacing," мм"));
    union() {
        linear_extrude(height=chassis_thickness) block_footprint_2d();
        for (y=[0:cells_y-1], x=[0:cells_x-1])
            translate([x*pitch,y*pitch,0]) solid_stud(chassis_thickness);
        for (i=[0:intervals]) {
            x=-pitch/2+axle_end_inset+i*spacing;
            translate([x,(cells_y-0.5)*pitch,0]) snap_axle();
            translate([x,-pitch/2,0]) rotate([0,0,180]) snap_axle();
        }
    }
}
module separate_wheel() {
    difference() {
        cylinder(d=wheel_diameter,h=wheel_thickness);
        translate([0,0,-eps]) cylinder(d=wheel_bore_diameter,h=wheel_thickness+2*eps);
        translate([0,0,wheel_thickness-wheel_recess_depth])
            cylinder(d=wheel_recess_diameter,h=wheel_recess_depth+eps);
    }
}

// Неподвижный рельсовый переходник; паз и замки — приближённо по исходному STL.
module brio_top() {
    w=brio_width; l=brio_length; h=brio_height;
    mr=brio_male_radius-brio_clearance;
    mn=brio_male_neck-2*brio_clearance;
    difference() {
        union() {
            translate([-l/2,-w/2,0]) cube([l,w,h]);
            translate([-l/2-brio_male_offset,-mn/2,0])
                cube([brio_male_offset+eps,mn,h]);
            translate([-l/2-brio_male_offset,0,0]) cylinder(r=mr,h=h);
        }
        translate([l/2-brio_female_offset,0,-eps])
            cylinder(r=brio_female_radius+brio_clearance,h=h+2*eps);
        translate([l/2-brio_female_offset,-(brio_female_neck+2*brio_clearance)/2,-eps])
            cube([brio_female_offset+eps,brio_female_neck+2*brio_clearance,h+2*eps]);
        for (s=[-1,1])
            translate([-l/2-eps,s*brio_groove_spacing/2,h]) rotate([90,0,90])
                linear_extrude(height=l+2*eps)
                    polygon([[-brio_groove_bottom/2,-brio_groove_depth],
                             [brio_groove_bottom/2,-brio_groove_depth],
                             [brio_groove_top/2,eps],[-brio_groove_top/2,eps]]);
    }
}
module adapter() {
    union() {
        intersection() {
            union() for (c=cells)
                translate([c[0]*pitch,c[1]*pitch,0]) cell_shell(adapter_height,adapter_roof,adapter_rib_depth);
            linear_extrude(height=adapter_height+eps) block_footprint_2d();
        }
        translate([(cells_x-1)*pitch/2,(cells_y-1)*pitch/2,adapter_height-eps]) brio_top();
    }
}

if (part == "block") normal_block();
else if (part == "wheel_base") wheeled_base();
else if (part == "wheel") separate_wheel();
else if (part == "brio_adapter") adapter();
