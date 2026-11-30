// Параметрический кирпичик по Lego/Brick_fixed_tro.stl (2×4).
// Размеры в мм. Открытая сторона снизу, шипы сверху. F6 → экспорт STL.

/* [Форма] */
cells_x = 2; // [1:28]
cells_y = 4; // [1:28]
// false: прямоугольник; true: использовать cell_map ниже.
use_cell_map = false;
// Что строить: обычный кирпич или тонкая пластина.
part = "brick"; // [brick:Кирпич 9.6 мм,plate:Пластина 3.2 мм,baseplate:Основание 2 мм]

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
nx = use_cell_map ? len(cell_map[0]) : cells_x;
ny = use_cell_map ? len(cell_map) : cells_y;
effective_stud_diameter = stud_diameter - stud_diameter_reduction;
// Пластина — тот же кирпич, но корпус 3,2 мм и крыша 1,0 мм: глубина полости
// 2,2 мм, шип 1,7 мм входит полностью. Кирпич использует body_height и roof.
is_plate = part == "plate";
is_baseplate = part == "baseplate";
effective_body_height = is_plate ? 3.2 : body_height;
effective_roof = is_plate ? 1.0 : roof;
// Узкие детали (1×1 и полосы 1×N) не имеют трубок — им нужна более толстая
// внутренняя стенка, иначе они держатся только на трении кромок.
narrow = nx == 1 || ny == 1;
inner_wall = wall + (narrow ? narrow_wall_extra : 0);

assert(cells_x >= 1 && cells_y >= 1 && cells_x == floor(cells_x) && cells_y == floor(cells_y), "Размеры блока должны быть целыми и не меньше 1");
assert(part == "brick" || part == "plate" || part == "baseplate", "Неизвестный тип детали: brick, plate или baseplate");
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

function cell_value(x, y) =
    x < 0 || y < 0 || x >= nx || y >= ny ? 0 :
    use_cell_map ? cell_map[y][x] : 1;
function occupied(x, y) = cell_value(x, y) != 0;

// Объединяем всю сетку до вычитания полости: внутренних стенок между ячейками нет.
module footprint() {
    offset(delta=-body_clearance/2)
        union()
            for (y = [0:ny-1], x = [0:nx-1])
                if (occupied(x, y))
                    translate([x*pitch, y*pitch]) square([pitch, pitch]);
}

module shell() {
    difference() {
        linear_extrude(height=effective_body_height) footprint();
        translate([0, 0, -eps])
            linear_extrude(height=effective_body_height-effective_roof+eps)
                offset(delta=-inner_wall) footprint();
    }
}

module tube() {
    difference() {
        cylinder(d=tube_outer_diameter, h=effective_body_height-effective_roof+eps);
        translate([0, 0, -eps])
            cylinder(d=tube_inner_diameter, h=effective_body_height-effective_roof+3*eps);
    }
}

module brick() {
    union() {
        shell();
        for (y = [0:ny-1], x = [0:nx-1]) {
            if (cell_value(x, y) == 1)
                translate([(x+0.5)*pitch, (y+0.5)*pitch, effective_body_height-eps])
                    cylinder(d=effective_stud_diameter, h=stud_height+eps);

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

if (is_baseplate) baseplate(); else brick();
