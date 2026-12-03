// Параметрический кирпичик по Lego/Brick_fixed_tro.stl (2×4).
// Размеры в мм. Открытая сторона снизу, шипы сверху. F6 → экспорт STL.
// Кроме кирпича, пластины и основания есть скат (крыша), кирпич-ось и колесо.

/* [Форма] */
cells_x = 2; // [1:28]
cells_y = 4; // [1:28]
// false: прямоугольник; true: использовать cell_map ниже.
use_cell_map = false;
// Что строить: кирпич, пластина, основание, скат, кирпич-ось или колесо.
part = "brick"; // [brick:Кирпич 9.6 мм,plate:Пластина 3.2 мм,baseplate:Основание 2 мм,slope:Скат 45°,axle:Кирпич-ось,wheel:Колесо]

/* [Корпус] */
pitch = 8.0;
body_height = 9.6;
wall = 1.6;
roof = 1.6;
// Суммарное уменьшение ширины и длины относительно сетки, мм.
body_clearance = 0.0;
// Для деталей шириной в одну ячейку (1×1, 1×N): дополнительная толщина
// внутренней стенки, чтобы они крепче держались. 0 — как раньше.
narrow_wall_extra = 0.1;
// Толщина поля основания (baseplate), мм, без шипов.
baseplate_thickness = 2.0;

/* [Скат] */
// Высота нижней кромки ската над основанием кирпича, мм.
// При 1,6 мм и шаге 8 мм уклон получается ровно 45°.
slope_front_height = 1.6;

/* [Ось и колесо] */
// Насколько боковой шип кирпича-оси выступает из стенки, мм.
// Колесо надевается на него центральной трубкой.
side_stud_length = 3.2;
// Наружный диаметр колеса, мм. Толщина колеса равна высоте корпуса кирпича.
wheel_diameter = 24.0;

/* [Шипы] */
stud_diameter = 5.1;
// Чуть длиннее прежних 1,6 мм: лучше держит, не требуя тугой посадки.
stud_height = 1.7;
// Уменьшение полного диаметра, мм; больше = менее тугая посадка.
stud_diameter_reduction = 0.0;

/* [Нижнее крепление] */
// Трубки между четырьмя шипами; стержни — в участках шириной в одну ячейку.
// На самую малость меньше прежних 6,52 мм: меньше зажимают шипы.
tube_outer_diameter = 6.44;
tube_inner_diameter = 4.8;
// Чуть толще прежних 3,2 мм: узкие детали 1×N не отваливаются.
rod_diameter = 3.3;

/* [Качество] */
facets = 96; // [24:12:192]

/* [Пользовательская маска] */
// Строки — Y от переднего края к заднему, столбцы — X слева направо.
// 0 = нет ячейки; 1 = ячейка с шипом; 2 = ячейка без шипа.
// Пример L-образного блока; включите use_cell_map выше.
cell_map = [
    [1, 0],
    [1, 0],
    [1, 1]
];

/* [Hidden] */
$fn = facets;
eps = 0.02;
big = 1000;
nx = use_cell_map ? len(cell_map[0]) : cells_x;
ny = use_cell_map ? len(cell_map) : cells_y;
effective_stud_diameter = stud_diameter - stud_diameter_reduction;
// Пластина — тот же кирпич, но корпус 3,2 мм и крыша 1,0 мм: глубина полости
// 2,2 мм, шип 1,7 мм входит полностью. Кирпич использует body_height и roof.
is_plate = part == "plate";
is_baseplate = part == "baseplate";
is_slope = part == "slope";
is_axle = part == "axle";
is_wheel = part == "wheel";
effective_body_height = is_plate ? 3.2 : body_height;
effective_roof = is_plate ? 1.0 : roof;
// Узкие детали (1×1 и полосы 1×N) не имеют трубок — им нужна более толстая
// внутренняя стенка, иначе они держатся только на трении кромок.
narrow = !is_wheel && (nx == 1 || ny == 1);
inner_wall = wall + (narrow ? narrow_wall_extra : 0);
// Скат: от кромки высотой slope_front_height у переднего края (y = 0) до полной
// высоты на расстоянии одной ячейки, дальше крыша ровная.
slope_angle = atan((effective_body_height - slope_front_height) / pitch);
// На столько плоскость полости ниже плоскости ската, чтобы толщина крыши,
// замеренная перпендикулярно скату, осталась равной roof.
slope_drop = effective_roof / cos(slope_angle);

assert(cells_x >= 1 && cells_y >= 1 && cells_x == floor(cells_x) && cells_y == floor(cells_y), "Размеры блока должны быть целыми и не меньше 1");
assert(part == "brick" || part == "plate" || part == "baseplate" || part == "slope" || part == "axle" || part == "wheel", "Неизвестный тип детали: brick, plate, baseplate, slope, axle или wheel");
assert(!use_cell_map || (len(cell_map) > 0 && len(cell_map[0]) > 0 && min([for (row = cell_map) len(row) == len(cell_map[0]) ? 1 : 0]) == 1), "Маска должна быть непустой и прямоугольной");
assert(!use_cell_map || min([for (row = cell_map, v = row) (v == 0 || v == 1 || v == 2) ? 1 : 0]) == 1, "В маске допустимы только 0, 1 и 2");
assert(!use_cell_map || max([for (row = cell_map, v = row) v]) > 0, "Маска не содержит ячеек");
assert(pitch > 0 && body_height > 0 && wall > 0 && roof > 0 && roof < body_height, "Проверьте размеры корпуса и крышу");
assert(effective_body_height > 0 && effective_roof > 0 && effective_roof < effective_body_height, "Проверьте высоту детали и крышу");
assert(!is_baseplate || baseplate_thickness > 0, "Толщина основания должна быть больше нуля");
assert(narrow_wall_extra >= 0 && 2*(wall+narrow_wall_extra) + body_clearance < pitch, "Усиление стенки не помещается в ячейку");
assert(body_clearance >= 0 && 2*wall + body_clearance < pitch, "Стенки или зазор слишком велики для ячейки");
assert(stud_diameter_reduction >= 0 && effective_stud_diameter > 0 && effective_stud_diameter < pitch - body_clearance && stud_height > 0, "Проверьте размеры шипа");
assert(tube_inner_diameter > 0 && tube_outer_diameter > tube_inner_diameter && tube_outer_diameter < pitch, "Проверьте диаметры трубки");
assert(rod_diameter > 0 && rod_diameter < pitch - 2*wall - body_clearance, "Стержень не помещается в полости");
assert(facets >= 12 && facets == floor(facets), "Число граней должно быть целым и не меньше 12");
// Основание, скат и кирпич-ось строятся полным прямоугольником: маска для них не нужна.
full_rect = !use_cell_map
    || min([for (row = cell_map, v = row) v == 1 ? 1 : 0]) == 1;
assert(!is_slope || (full_rect && ny >= 2), "Скат — прямоугольник глубиной не меньше двух ячеек: одна под уклоном, вторая ровная");
assert(!is_slope || (slope_front_height > 0 && slope_front_height < body_height), "Высота кромки ската должна быть больше 0 и меньше высоты корпуса");
assert(!is_axle || full_rect, "Кирпич-ось — только полный прямоугольник");
assert(!is_axle || (side_stud_length > 0 && side_stud_length < body_height - roof), "Длина бокового шипа должна быть больше 0 и меньше глубины полости (высота корпуса минус крыша)");
assert(!is_wheel || wheel_diameter > tube_outer_diameter + 4*wall, "Диаметр колеса слишком мал: не помещаются трубка и стенки");

function cell_value(x, y) =
    x < 0 || y < 0 || x >= nx || y >= ny ? 0 :
    use_cell_map ? cell_map[y][x] : 1;
function occupied(x, y) = cell_value(x, y) != 0;

// Объединяем всю сетку до вычитания полости: внутренних стенок между ячейками нет.
// У колеса вместо сетки — круг; его центр в (диаметр/2, диаметр/2), чтобы, как у остальных
// деталей, левый нижний угол габарита совпадал с началом координат.
module footprint() {
    offset(delta=-body_clearance/2)
        if (is_wheel)
            translate([wheel_diameter/2, wheel_diameter/2]) circle(d=wheel_diameter);
        else
            union()
                for (y = [0:ny-1], x = [0:nx-1])
                    if (occupied(x, y))
                        translate([x*pitch, y*pitch]) square([pitch, pitch]);
}

module body() {
    linear_extrude(height=effective_body_height) footprint();
}

module cavity() {
    translate([0, 0, -eps])
        linear_extrude(height=effective_body_height-effective_roof+eps)
            offset(delta=-inner_wall) footprint();
}

module shell() {
    difference() {
        body();
        cavity();
    }
}

module tube() {
    difference() {
        cylinder(d=tube_outer_diameter, h=effective_body_height-effective_roof+eps);
        translate([0, 0, -eps])
            cylinder(d=tube_inner_diameter, h=effective_body_height-effective_roof+3*eps);
    }
}

module studs() {
    for (y = [0:ny-1], x = [0:nx-1])
        // У ската передняя ячейка уходит под уклон: шипы только на ровных рядах.
        if (cell_value(x, y) == 1 && (!is_slope || y >= 1))
            translate([(x+0.5)*pitch, (y+0.5)*pitch, effective_body_height-eps])
                cylinder(d=effective_stud_diameter, h=stud_height+eps);
}

module tubes() {
    for (y = [0:ny-1], x = [0:nx-1]) {
        // Трубка только там, где вокруг точки присутствуют все четыре ячейки.
        if (occupied(x, y) && occupied(x+1, y) && occupied(x, y+1) && occupied(x+1, y+1))
            translate([(x+1)*pitch, (y+1)*pitch, 0]) tube();

        // В коридоре шириной в одну ячейку между шипами нужен стержень.
        if (occupied(x, y) && occupied(x+1, y) &&
            !occupied(x, y-1) && !occupied(x+1, y-1) &&
            !occupied(x, y+1) && !occupied(x+1, y+1))
            translate([(x+1)*pitch, (y+0.5)*pitch, 0])
                cylinder(d=rod_diameter, h=effective_body_height-effective_roof+eps);
        if (occupied(x, y) && occupied(x, y+1) &&
            !occupied(x-1, y) && !occupied(x-1, y+1) &&
            !occupied(x+1, y) && !occupied(x+1, y+1))
            translate([(x+0.5)*pitch, (y+1)*pitch, 0])
                cylinder(d=rod_diameter, h=effective_body_height-effective_roof+eps);
    }
}

// Всё, что выше плоскости ската, опущенной (или поднятой) на dz.
module above_slope(dz = 0) {
    translate([0, 0, slope_front_height + dz])
        rotate([slope_angle, 0, 0])
            translate([-big, -big, 0])
                cube([2*big, 2*big, big]);
}

// Скат: передняя ячейка срезана наклонной плоскостью. Крыша под скатом имеет ту же
// толщину, что у кирпича, поэтому полость под скатом заполнена до параллельной плоскости,
// отстоящей от ската на толщину крыши.
module slope() {
    difference() {
        union() {
            shell();
            intersection() {
                cavity();
                above_slope(-slope_drop);
                translate([-big, -big, -big]) cube([2*big, big + pitch, 2*big]); // только передняя ячейка
            }
            tubes();
        }
        above_slope(0);
    }
}

// Кирпич-ось: обычный кирпич с боковым шипом посередине передней стенки (y = 0)
// на высоте середины корпуса. Колесо надевается на этот шип трубкой и крутится на нём.
module side_stud() {
    translate([nx*pitch/2, body_clearance/2 + eps, effective_body_height/2])
        rotate([90, 0, 0])
            cylinder(d=effective_stud_diameter, h=side_stud_length+eps);
}

// Колесо: круглый кирпич толщиной с обычный, в центре одна трубка, сверху шип-ступица.
module wheel() {
    union() {
        shell();
        translate([wheel_diameter/2, wheel_diameter/2, 0]) tube();
        translate([wheel_diameter/2, wheel_diameter/2, effective_body_height-eps])
            cylinder(d=effective_stud_diameter, h=stud_height+eps);
    }
}

// Основание (baseplate): плоское поле без полости и нижних трубок,
// сверху — обычные шипы. Толщина поля задаётся baseplate_thickness.
module baseplate() {
    union() {
        linear_extrude(height=baseplate_thickness) footprint();
        for (y = [0:ny-1], x = [0:nx-1])
            if (cell_value(x, y) == 1)
                translate([(x+0.5)*pitch, (y+0.5)*pitch, baseplate_thickness-eps])
                    cylinder(d=effective_stud_diameter, h=stud_height+eps);
    }
}

if (is_baseplate) baseplate();
else if (is_wheel) wheel();
else if (is_slope) union() { slope(); studs(); }
else union() { shell(); tubes(); studs(); if (is_axle) side_stud(); }
