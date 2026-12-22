#include"game.h"

void game()
{
    char mine[ROWS][COLS];
    char show[ROWS][COLS];

    Initboard(mine,ROWS,COLS,'0');
    Initboard(show,ROWS,COLS,'*');

    Displayboard(show,ROW,COL);
    //Displayboard(mine,ROW,COL);

    Setmine(mine,ROW,COL);

    Findmine(mine,show,ROW,COL);
}

void menu()
{
    printf("----------------------\n");
    printf("----------------------\n");
    printf("--------1.play--------\n");
    printf("--------0.exit--------\n");
    printf("----------------------\n");
    printf("----------------------\n");
}

int main()
{
    SetConsoleOutputCP(65001);
    srand((unsigned int)time(NULL));
    int input = 0;
    do
    {
        menu();
        printf("请输入您的选择\n");
        scanf("%d",&input);
        switch(input)
        {
            case 1 :
            game();
            break;
            case 0 :
            printf("游戏结束\n");
            break;
            default:
            printf("请重新输入\n");
        }
    }while(input);
    return 0;
}